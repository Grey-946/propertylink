import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';
import { CreateFeaturedDto } from './dto/create-featured.dto';

const featuredInclude = {
  property: {
    include: {
      owner: { select: { fullName: true, phone: true } },
      images: true,
      amenities: true,
    },
  },
} satisfies Prisma.FeaturedListingInclude;

function expiry(days: number) {
  return new Date(Date.now() + days * 86_400_000);
}

@Injectable()
export class FeaturedService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  async request(userId: string, role: string, dto: CreateFeaturedDto) {
    const property = await this.prisma.property.findUnique({
      where: { id: dto.propertyId },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    if (property.ownerId !== userId && role !== 'ADMIN') {
      throw new ForbiddenException('You do not own this property');
    }

    if (property.status !== 'APPROVED') {
      throw new BadRequestException(
        'Only approved listings can be featured',
      );
    }

    const existing = await this.prisma.featuredListing.findUnique({
      where: { propertyId: dto.propertyId },
    });

    if (existing) {
      throw new ConflictException(
        'This property already has a featured listing',
      );
    }

    const days = dto.durationDays ?? 7;
    const featured = await this.prisma.featuredListing.create({
      data: {
        propertyId: dto.propertyId,
        createdById: userId,
        active: false,
        expiresAt: expiry(days),
      },
      include: featuredInclude,
    });

    await this.audit.log(userId, 'FEATURED_REQUESTED', 'FeaturedListing', featured.id, {
      propertyId: dto.propertyId,
      durationDays: days,
    });

    return {
      ...featured,
      instructions:
        'Featured placement is pending payment confirmation. Once paid, an admin activates it and it appears on the homepage.',
    };
  }

  async activate(id: string, actorId: string, durationDays = 7) {
    const existing = await this.prisma.featuredListing.findUnique({
      where: { id },
      include: { property: { select: { ownerId: true, title: true } } },
    });

    if (!existing) {
      throw new NotFoundException('Featured listing not found');
    }

    const now = new Date();
    const updated = await this.prisma.featuredListing.update({
      where: { id },
      data: { active: true, startsAt: now, expiresAt: expiry(durationDays) },
      include: featuredInclude,
    });

    await this.audit.log(actorId, 'FEATURED_ACTIVATED', 'FeaturedListing', id, {
      propertyId: existing.propertyId,
      durationDays,
    });

    await this.notifications.notify(
      existing.property.ownerId,
      'Listing featured',
      `Your property "${existing.property.title}" is now featured.`,
    );

    return updated;
  }

  async listPublic() {
    return this.prisma.featuredListing.findMany({
      where: {
        active: true,
        startsAt: { lte: new Date() },
        expiresAt: { gt: new Date() },
        property: { status: 'APPROVED' },
      },
      include: featuredInclude,
      orderBy: { createdAt: 'desc' },
      take: 24,
    });
  }

  async listMine(userId: string, role: string) {
    return this.prisma.featuredListing.findMany({
      where:
        role === 'ADMIN'
          ? undefined
          : {
              OR: [
                { createdById: userId },
                { property: { ownerId: userId } },
              ],
            },
      include: featuredInclude,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async cancel(id: string, userId: string, role: string) {
    const existing = await this.prisma.featuredListing.findUnique({
      where: { id },
      include: { property: { select: { ownerId: true } } },
    });

    if (!existing) {
      throw new NotFoundException('Featured listing not found');
    }

    if (
      role !== 'ADMIN' &&
      existing.createdById !== userId &&
      existing.property.ownerId !== userId
    ) {
      throw new ForbiddenException('Not allowed to cancel this featured listing');
    }

    await this.prisma.featuredListing.delete({ where: { id } });
    await this.audit.log(userId, 'FEATURED_CANCELLED', 'FeaturedListing', id, {
      propertyId: existing.propertyId,
    });

    return { deleted: true, id };
  }
}
