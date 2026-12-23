import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { TrustService } from '../verification/trust.service';

import { CreatePropertyDto } from './dto/create-property.dto';
import { UpdatePropertyDto } from './dto/update-property.dto';
import { SearchPropertyDto } from './dto/search-property.dto';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';
import { SubscriptionsService } from '../payments/subscriptions.service';
import { SavedSearchesService } from '../saved-searches/saved-searches.service';
import {
  PropertyType,
  ListingType,
  PropertyStatus,
  Role,
  Prisma,
} from '@prisma/client';

export type PropertySort = 'newest' | 'price_asc' | 'price_desc' | 'oldest';

export const PROPERTY_SORTS: PropertySort[] = [
  'newest',
  'oldest',
  'price_asc',
  'price_desc',
];

export interface PropertyFilters {
  region?: string;
  district?: string;
  ward?: string;
  propertyType?: PropertyType;
  listingType?: ListingType;
  search?: string;
  minPrice?: number;
  maxPrice?: number;
  bedrooms?: number;
  bathrooms?: number;
  sort?: PropertySort;
  status?: PropertyStatus;
  page?: number;
  limit?: number;
}

const propertyInclude = {
  owner: {
    select: {
      id: true,
      fullName: true,
      phone: true,
      role: true,
      accountStatus: true,
verification: {
          select: {
            status: true,
            nidaStatus: true,
            licenseStatus: true,
            nidaVerifiedAt: true,
            licenseVerifiedAt: true,
            reviewedAt: true,
          },
        },
    },
  },
  images: true,
  amenities: true,
} satisfies Prisma.PropertyInclude;

@Injectable()
export class PropertiesService {
  constructor(
    private prisma: PrismaService,
    private cloudinaryService: CloudinaryService,
    private notifications: NotificationsService,
    private audit: AuditService,
    private subscriptions: SubscriptionsService,
    private savedSearches: SavedSearchesService,
    private trust: TrustService,
  ) {}

  private normalizeAmenityNames(names?: string[]): string[] {
    if (!names) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const raw of names) {
      const name = raw.trim().slice(0, 80);
      if (!name) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(name);
    }
    return result;
  }

  /**
   * Resolve amenity names to records case-insensitively so "parking" reuses
   * the existing "Parking" row instead of creating a near-duplicate.
   */
  private async resolveAmenityIds(names: string[]): Promise<string[]> {
    if (!names.length) return [];

    const existing = await this.prisma.amenity.findMany({
      where: { name: { in: names, mode: 'insensitive' } },
    });
    const byLower = new Map(
      existing.map((a) => [a.name.toLowerCase(), a.id] as const),
    );

    const ids: string[] = [];
    for (const name of names) {
      const found = byLower.get(name.toLowerCase());
      if (found) {
        ids.push(found);
        continue;
      }
      try {
        const created = await this.prisma.amenity.create({ data: { name } });
        ids.push(created.id);
        byLower.set(name.toLowerCase(), created.id);
      } catch {
        const retry = await this.prisma.amenity.findFirst({
          where: { name: { equals: name, mode: 'insensitive' } },
        });
        if (retry) ids.push(retry.id);
      }
    }

    return [...new Set(ids)];
  }

  async create(
    dto: CreatePropertyDto,
    userId: string,
  ) {
    const user = await this.prisma.user.findUnique({
      where: {
        id: userId,
      },

      select: {
        id: true,
        role: true,
        accountStatus: true,
        verification: {
          select: {
            status: true,
          },
        },
      },
    });

    if (
      !user ||
      user.accountStatus !== 'ACTIVE'
    ) {
      throw new ForbiddenException(
        'Account unavailable',
      );
    }

    const isAdmin = user.role === Role.ADMIN;

    const isVerifiedAgent =
      user.role === Role.AGENT &&
      user.verification?.status === 'APPROVED';

    if (!isAdmin && !isVerifiedAgent) {
      throw new ForbiddenException(
        'Agent verification is required',
      );
    }

    if (
      dto.status &&
      dto.status !== PropertyStatus.DRAFT &&
      dto.status !== PropertyStatus.PENDING
    ) {
      throw new BadRequestException(
        'New listings can only start as DRAFT or PENDING',
      );
    }

    await this.subscriptions.assertCanCreateListing(userId);

    const { amenities, ...rest } = dto;
    const amenityNames = this.normalizeAmenityNames(amenities);
    const amenityIds = await this.resolveAmenityIds(amenityNames);

    const created = await this.prisma.property.create({
      data: {
        ...rest,
        ownerId: userId,
        ...(amenityIds.length
          ? { amenities: { connect: amenityIds.map((id) => ({ id })) } }
          : {}),
      },
      include: propertyInclude,
    });

    await this.audit.log(userId, 'PROPERTY_CREATED', 'Property', created.id, {
      title: created.title,
      status: created.status,
    });

    return created;
  }

  private toMarketplaceListing<T extends { owner: unknown }>(property: T) {
    const owner = property.owner as {
      id: string;
      fullName: string;
      role: string;
      accountStatus: string;
      verification?: {
        status: string;
        nidaStatus: string;
        licenseStatus: string;
        nidaVerifiedAt?: Date | null;
        licenseVerifiedAt?: Date | null;
        reviewedAt?: Date | null;
        revokedAt?: Date | null;
      } | null;
    };

    const verified =
      owner.role === 'AGENT' &&
      owner.accountStatus === 'ACTIVE' &&
      this.trust.isCurrentlyTrusted(
        {
          status: (owner.verification?.status ??
            'NOT_SUBMITTED') as never,
          nidaStatus: (owner.verification?.nidaStatus ??
            'NOT_CHECKED') as never,
          licenseStatus: (owner.verification?.licenseStatus ??
            'NOT_CHECKED') as never,
          nidaVerifiedAt: owner.verification?.nidaVerifiedAt ?? null,
          licenseVerifiedAt: owner.verification?.licenseVerifiedAt ?? null,
          reviewedAt: owner.verification?.reviewedAt ?? null,
        },
        new Date(),
      );

    return {
      ...property,
      agent: {
        id: owner.id,
        fullName: owner.fullName,
        verified,
      },
    };
  }

  async findAll(filters: PropertyFilters = {}) {
    if (
      filters.propertyType &&
      !Object.values(PropertyType).includes(filters.propertyType)
    ) {
      throw new BadRequestException(
        `propertyType must be one of: ${Object.values(PropertyType).join(', ')}`,
      );
    }

    if (
      filters.listingType &&
      !Object.values(ListingType).includes(filters.listingType)
    ) {
      throw new BadRequestException(
        `listingType must be one of: ${Object.values(ListingType).join(', ')}`,
      );
    }

    if (
      filters.status &&
      !Object.values(PropertyStatus).includes(filters.status)
    ) {
      throw new BadRequestException(
        `status must be one of: ${Object.values(PropertyStatus).join(', ')}`,
      );
    }

    const numericFilters: Array<[string, number | undefined]> = [
      ['minPrice', filters.minPrice],
      ['maxPrice', filters.maxPrice],
      ['bedrooms', filters.bedrooms],
      ['bathrooms', filters.bathrooms],
      ['page', filters.page],
      ['limit', filters.limit],
    ];

    for (const [name, value] of numericFilters) {
      if (value !== undefined && (Number.isNaN(value) || value < 0)) {
        throw new BadRequestException(`${name} must be a non-negative number`);
      }
    }

    if (
      filters.minPrice !== undefined &&
      filters.maxPrice !== undefined &&
      filters.minPrice > filters.maxPrice
    ) {
      throw new BadRequestException('minPrice cannot be greater than maxPrice');
    }

    if (filters.bedrooms !== undefined && !Number.isInteger(filters.bedrooms)) {
      throw new BadRequestException('bedrooms must be a whole number');
    }

    if (filters.bathrooms !== undefined && !Number.isInteger(filters.bathrooms)) {
      throw new BadRequestException('bathrooms must be a whole number');
    }

    if (filters.sort && !PROPERTY_SORTS.includes(filters.sort)) {
      throw new BadRequestException(
        `sort must be one of: ${PROPERTY_SORTS.join(', ')}`,
      );
    }

    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.min(100, Math.max(1, filters.limit ?? 20));

    const where: Prisma.PropertyWhereInput = {
      status: filters.status ?? PropertyStatus.APPROVED,
      ...(filters.region && { region: filters.region }),
      ...(filters.district && { district: filters.district }),
      ...(filters.ward && { ward: filters.ward }),
      ...(filters.propertyType && { propertyType: filters.propertyType }),
      ...(filters.listingType && { listingType: filters.listingType }),
      ...(filters.bedrooms !== undefined && { bedrooms: filters.bedrooms }),
      ...(filters.bathrooms !== undefined && { bathrooms: filters.bathrooms }),
      ...((filters.minPrice !== undefined || filters.maxPrice !== undefined) && {
        price: {
          ...(filters.minPrice !== undefined && { gte: filters.minPrice }),
          ...(filters.maxPrice !== undefined && { lte: filters.maxPrice }),
        },
      }),
      ...(filters.search && {
        OR: [
          { title: { contains: filters.search, mode: 'insensitive' } },
          { description: { contains: filters.search, mode: 'insensitive' } },
        ],
      }),
    };

    const orderBy: Prisma.PropertyOrderByWithRelationInput =
      filters.sort === 'price_asc'
        ? { price: 'asc' }
        : filters.sort === 'price_desc'
          ? { price: 'desc' }
          : filters.sort === 'oldest'
            ? { createdAt: 'asc' }
            : { createdAt: 'desc' };

    const properties = await this.prisma.property.findMany({
      where,
      include: propertyInclude,
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
    });

    return properties.map((property) => this.toMarketplaceListing(property));
  }

  async search(query: SearchPropertyDto, statusOverride?: PropertyStatus) {
    return this.findAll({
      region: query.region,
      district: query.district,
      ward: query.ward,
      propertyType: query.propertyType,
      listingType: query.listingType,
      status: statusOverride,
      search: query.search,
      minPrice:
        query.minPrice !== undefined ? Number(query.minPrice) : undefined,
      maxPrice:
        query.maxPrice !== undefined ? Number(query.maxPrice) : undefined,
      bedrooms:
        query.bedrooms !== undefined ? Number(query.bedrooms) : undefined,
      bathrooms:
        query.bathrooms !== undefined ? Number(query.bathrooms) : undefined,
      sort: query.sort as PropertySort | undefined,
      page: query.page !== undefined ? Number(query.page) : undefined,
      limit: query.limit !== undefined ? Number(query.limit) : undefined,
    });
  }

  async findOne(id: string) {
    const property = await this.prisma.property.findUnique({
      where: {
        id,
      },
      include: propertyInclude,
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    return property;
  }
  async findPublicOne(
    id: string,
    viewer?: { id: string; role: string } | null,
  ) {
    const property = await this.findOne(id);

    const isPublic = property.status === PropertyStatus.APPROVED;
    const isOwnerOrAdmin =
      viewer &&
      (viewer.id === property.ownerId || viewer.role === 'ADMIN');

    if (!isPublic && !isOwnerOrAdmin) {
      throw new NotFoundException('Property not found');
    }

    if (viewer && viewer.id !== property.ownerId) {
      try {
        await this.prisma.propertyView.create({
          data: { userId: viewer.id, propertyId: property.id },
        });
      } catch {
        // View tracking must never break property reads.
      }
    }

    return property;
  }

  async getRecommendations(userId: string, limit = 6) {
    const take = Math.min(20, Math.max(1, Math.floor(limit) || 6));

    const [views, favorites] = await Promise.all([
      this.prisma.propertyView.findMany({
        where: { userId },
        orderBy: { viewedAt: 'desc' },
        take: 50,
        include: {
          property: { select: { region: true, propertyType: true } },
        },
      }),
      this.prisma.favorite.findMany({
        where: { userId },
        include: {
          property: { select: { region: true, propertyType: true } },
        },
      }),
    ]);

    const regionAffinity = new Map<string, number>();
    const typeAffinity = new Map<string, number>();
    const bump = (map: Map<string, number>, key: string, by: number) =>
      map.set(key, (map.get(key) ?? 0) + by);

    for (const view of views) {
      bump(regionAffinity, view.property.region, 1);
      bump(typeAffinity, view.property.propertyType, 1);
    }
    for (const favorite of favorites) {
      bump(regionAffinity, favorite.property.region, 2);
      bump(typeAffinity, favorite.property.propertyType, 2);
    }

    const excludeIds = [
      ...new Set([
        ...views.map((v) => v.propertyId),
        ...favorites.map((f) => f.propertyId),
      ]),
    ];

    const candidates = await this.prisma.property.findMany({
      where: {
        status: PropertyStatus.APPROVED,
        ownerId: { not: userId },
        ...(excludeIds.length ? { id: { notIn: excludeIds } } : {}),
      },
      include: propertyInclude,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    return candidates
      .map((property) => ({
        property,
        score:
          (regionAffinity.get(property.region) ?? 0) * 3 +
          (typeAffinity.get(property.propertyType) ?? 0) * 2,
      }))
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return (
          b.property.createdAt.getTime() - a.property.createdAt.getTime()
        );
      })
      .slice(0, take)
      .map(({ property }) => property);
  }

  async approve(id: string, actorId?: string) {
    return this.setStatus(id, PropertyStatus.APPROVED, actorId);
  }

  async reject(id: string, actorId?: string) {
    return this.setStatus(id, PropertyStatus.REJECTED, actorId);
  }

  private async setStatus(id: string, status: PropertyStatus, actorId?: string) {
    const property = await this.prisma.property.findUnique({
      where: { id },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    const updated = await this.prisma.property.update({
      where: { id },
      data: { status },
      include: propertyInclude,
    });

    await this.audit.log(
      actorId ?? null,
      status === PropertyStatus.APPROVED ? 'PROPERTY_APPROVED' : 'PROPERTY_REJECTED',
      'Property',
      id,
      {
        ownerId: property.ownerId,
        title: property.title,
      },
    );

    await this.notifications.notify(
      property.ownerId,
      status === PropertyStatus.APPROVED
        ? 'Property approved'
        : 'Property rejected',
      status === PropertyStatus.APPROVED
        ? `Your property "${property.title}" is now live.`
        : `Your property "${property.title}" was rejected by moderation. Please contact support for details.`,
    );

    if (status === PropertyStatus.APPROVED) {
      try {
        await this.savedSearches.notifyMatches(updated);
      } catch {
        // Saved-search alerts must never break moderation.
      }
    }

    return updated;
  }

  async markSold(id: string, userId: string, role?: string, soldPrice?: number) {
    const property = await this.findOne(id);
    this.assertOwner(property.ownerId, userId, role);

    const updated = await this.prisma.property.update({
      where: { id },
      data: {
        status: PropertyStatus.SOLD,
        soldAt: new Date(),
        soldPrice: soldPrice ?? property.price,
      },
      include: propertyInclude,
    });

    await this.audit.log(userId, 'PROPERTY_SOLD', 'Property', id, {
      ownerId: property.ownerId,
      soldPrice: updated.soldPrice,
    });

    if (property.ownerId !== userId) {
      await this.notifications.notify(
        property.ownerId,
        'Property sold',
        `Your property "${property.title}" was marked as sold.`,
      );
    }

    return updated;
  }

  async findByOwner(ownerId: string) {
    return this.prisma.property.findMany({
      where: { ownerId },
      include: propertyInclude,
      orderBy: { createdAt: 'desc' },
    });
  }

  async myProperties(userId: string) {
    return this.findByOwner(userId);
  }

  async update(
    id: string,
    dto: UpdatePropertyDto,
    userId: string,
    role: Role,
  ) {
    const property =
      await this.prisma.property.findUnique({
        where: { id },

        select: {
          id: true,
          ownerId: true,
        },
      });

    if (!property) {
      throw new NotFoundException(
        'Property not found',
      );
    }

    const isOwner = property.ownerId === userId;
    const isAdmin = role === Role.ADMIN;

    if (!isOwner && !isAdmin) {
      throw new ForbiddenException(
        'You cannot edit this property',
      );
    }

    // Status changes only happen through dedicated workflow endpoints
    // (submit-for-review, archive, approve/reject, sold) — never via PATCH.
    const { status: _status, amenities, ...data } = dto;

    const amenityInput: Prisma.PropertyUpdateInput['amenities'] =
      amenities !== undefined
        ? {
            set: (await this.resolveAmenityIds(
              this.normalizeAmenityNames(amenities),
            )).map((id) => ({ id })),
          }
        : undefined;

    const result = await this.prisma.property.updateMany({
      where: {
        id,
        ...(isAdmin ? {} : { ownerId: userId }),
      },

      data: {
        ...data,
        ...(amenityInput ? { amenities: amenityInput } : {}),
      },
    });

    if (result.count !== 1) {
      throw new NotFoundException(
        'Property unavailable',
      );
    }

    return this.prisma.property.findUnique({
      where: { id },
      include: propertyInclude,
    });
  }

  async submitForReview(id: string, userId: string, role?: string) {
    const property = await this.findOne(id);
    this.assertOwner(property.ownerId, userId, role);

    if (
      property.status !== PropertyStatus.DRAFT &&
      property.status !== PropertyStatus.REJECTED
    ) {
      throw new BadRequestException(
        'Only draft or rejected listings can be submitted for review',
      );
    }

    const updated = await this.prisma.property.update({
      where: { id },
      data: { status: PropertyStatus.PENDING },
      include: propertyInclude,
    });

    await this.audit.log(userId, 'PROPERTY_SUBMITTED', 'Property', id, {
      title: property.title,
      previousStatus: property.status,
    });

    return updated;
  }

  async archive(id: string, userId: string, role?: string) {
    const property = await this.findOne(id);
    this.assertOwner(property.ownerId, userId, role);

    if (property.status === PropertyStatus.ARCHIVED) {
      return property;
    }

    const updated = await this.prisma.property.update({
      where: { id },
      data: { status: PropertyStatus.ARCHIVED },
      include: propertyInclude,
    });

    await this.audit.log(userId, 'PROPERTY_ARCHIVED', 'Property', id, {
      title: property.title,
      previousStatus: property.status,
    });

    return updated;
  }

  async remove(
    id: string,
    userId: string,
    role: Role,
  ) {
    // Step 1: Find the property
    const property =
      await this.prisma.property.findUnique({
        where: {
          id,
        },

        select: {
          ownerId: true,
          title: true,
        },
      });

    // Step 2: Check if the property exists
    if (!property) {
      throw new NotFoundException(
        'Property not found',
      );
    }

    // Step 3: Check user permissions
    const isOwner = property.ownerId === userId;
    const isAdmin = role === Role.ADMIN;

    if (!isOwner && !isAdmin) {
      throw new ForbiddenException(
        'You cannot delete this property',
      );
    }

    // Step 4: Clean up related records and Cloudinary images
    const images = await this.prisma.propertyImage.findMany({
      where: { propertyId: id },
    });

    await this.prisma.propertyImage.deleteMany({
      where: { propertyId: id },
    });
    await this.prisma.favorite.deleteMany({ where: { propertyId: id } });
    await this.prisma.review.deleteMany({ where: { propertyId: id } });

    for (const image of images) {
      await this.cloudinaryService.deleteByUrl(image.imageUrl);
    }

    // Step 5: Delete with ownership enforced in the query
    const result = await this.prisma.property.deleteMany({
      where: {
        id,

        ...(isAdmin ? {} : { ownerId: userId }),
      },
    });

    if (result.count !== 1) {
      throw new NotFoundException(
        'Property unavailable',
      );
    }

    // Step 6: Audit log
    await this.audit.log(userId, 'PROPERTY_DELETED', 'Property', id, {
      title: property.title,
      ownerId: property.ownerId,
    });

    // Step 7: Return success response
    return {
      message: 'Property deleted successfully',
    };
  }

  async addImage(id: string, userId: string, role: string, imageUrl: string) {
    const property = await this.findOne(id);
    this.assertOwner(property.ownerId, userId, role);

    await this.prisma.propertyImage.create({
      data: { propertyId: id, imageUrl },
    });

    return this.findOne(id);
  }

  async removeImage(
    id: string,
    imageId: string,
    userId: string,
    role: string,
  ) {
    const property = await this.findOne(id);
    this.assertOwner(property.ownerId, userId, role);

    const image = await this.prisma.propertyImage.findFirst({
      where: { id: imageId, propertyId: id },
    });

    if (!image) {
      throw new NotFoundException('Image not found');
    }

    await this.prisma.propertyImage.delete({ where: { id: imageId } });
    await this.cloudinaryService.deleteByUrl(image.imageUrl);

    return this.findOne(id);
  }

  private assertOwner(
    propertyOwnerId: string,
    requesterId: string,
    role?: string,
  ) {
    if (propertyOwnerId !== requesterId && role !== 'ADMIN') {
      throw new ForbiddenException('You do not own this property');
    }
  }
}
