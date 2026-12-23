import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Property } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { MailService } from '../mail/mail.service';
import { CreateSavedSearchDto } from './dto/create-saved-search.dto';

function sameText(a?: string | null, b?: string | null) {
  if (!a) return true;
  return (b ?? '').trim().toLowerCase() === a.trim().toLowerCase();
}

@Injectable()
export class SavedSearchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
  ) {}

  async create(userId: string, dto: CreateSavedSearchDto) {
    if (
      dto.minPrice !== undefined &&
      dto.maxPrice !== undefined &&
      dto.minPrice > dto.maxPrice
    ) {
      throw new BadRequestException('minPrice cannot be greater than maxPrice');
    }

    const hasCriterion =
      dto.region ||
      dto.district ||
      dto.ward ||
      dto.propertyType ||
      dto.listingType ||
      dto.minPrice !== undefined ||
      dto.maxPrice !== undefined ||
      dto.bedrooms !== undefined;
    if (!hasCriterion) {
      throw new BadRequestException(
        'Set at least one search criterion (region, type, price, bedrooms, …)',
      );
    }

    return this.prisma.savedSearch.create({
      data: { ...dto, userId },
    });
  }

  async listMine(userId: string) {
    return this.prisma.savedSearch.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async setActive(id: string, userId: string, active: boolean) {
    const existing = await this.prisma.savedSearch.findFirst({
      where: { id, userId },
    });
    if (!existing) {
      throw new NotFoundException('Saved search not found');
    }
    return this.prisma.savedSearch.update({
      where: { id },
      data: { active },
    });
  }

  async remove(id: string, userId: string) {
    const existing = await this.prisma.savedSearch.findFirst({
      where: { id, userId },
    });
    if (!existing) {
      throw new NotFoundException('Saved search not found');
    }
    await this.prisma.savedSearch.delete({ where: { id } });
    return { deleted: true, id };
  }

  /**
   * Notify users whose active saved searches match a newly approved property.
   * Best-effort: callers must not fail moderation because alerts failed.
   */
  async notifyMatches(property: Property) {
    // Push matching into SQL (each saved field is "unset OR matches") so a
    // busy marketplace does not load every active saved search per approval.
    // The JS check below remains as a safety net.
    const searches = await this.prisma.savedSearch.findMany({
      where: {
        active: true,
        userId: { not: property.ownerId },
        AND: [
          {
            OR: [
              { region: null },
              { region: { equals: property.region, mode: 'insensitive' } },
            ],
          },
          {
            OR: [
              { district: null },
              { district: { equals: property.district, mode: 'insensitive' } },
            ],
          },
          {
            OR: [
              { ward: null },
              { ward: { equals: property.ward, mode: 'insensitive' } },
            ],
          },
          {
            OR: [
              { propertyType: null },
              { propertyType: property.propertyType },
            ],
          },
          {
            OR: [
              { listingType: null },
              { listingType: property.listingType },
            ],
          },
          { OR: [{ minPrice: null }, { minPrice: { lte: property.price } }] },
          { OR: [{ maxPrice: null }, { maxPrice: { gte: property.price } }] },
          {
            OR: [
              { bedrooms: null },
              { bedrooms: { lte: property.bedrooms ?? 0 } },
            ],
          },
        ],
      },
      include: { user: { select: { id: true, email: true } } },
    });

    for (const search of searches) {
      const matches =
        sameText(search.region, property.region) &&
        sameText(search.district, property.district) &&
        sameText(search.ward, property.ward) &&
        (!search.propertyType || search.propertyType === property.propertyType) &&
        (!search.listingType || search.listingType === property.listingType) &&
        (search.minPrice === null || property.price >= search.minPrice) &&
        (search.maxPrice === null || property.price <= search.maxPrice) &&
        (search.bedrooms === null ||
          (property.bedrooms ?? 0) >= search.bedrooms);

      if (!matches) continue;

      try {
        await this.notifications.notify(
          search.userId,
          'New property matches your saved search',
          `"${property.title}" in ${property.ward}, ${property.district} was just listed.`,
        );
        if (search.emailAlerts) {
          await this.mail.sendSavedSearchAlert(
            search.user.email,
            property.title,
            property.id,
          );
        }
        await this.prisma.savedSearch.update({
          where: { id: search.id },
          data: { lastNotifiedAt: new Date() },
        });
      } catch {
        // One bad alert must not stop notifications to other users.
      }
    }
  }
}
