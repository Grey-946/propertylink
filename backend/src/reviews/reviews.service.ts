import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { CreateReviewDto } from './dto/create-review.dto';

const reviewInclude = {
  user: {
    select: {
      fullName: true,
    },
  },
} satisfies Prisma.ReviewInclude;

@Injectable()
export class ReviewsService {
  constructor(private prisma: PrismaService) {}

  async create(userId: string, dto: CreateReviewDto) {
    const property = await this.prisma.property.findUnique({
      where: { id: dto.propertyId },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    return this.prisma.review.upsert({
      where: {
        propertyId_userId: {
          propertyId: dto.propertyId,
          userId,
        },
      },
      create: {
        propertyId: dto.propertyId,
        userId,
        rating: dto.rating,
        comment: dto.comment,
      },
      update: {
        rating: dto.rating,
        comment: dto.comment,
      },
      include: reviewInclude,
    });
  }

  async findByProperty(propertyId: string) {
    return this.prisma.review.findMany({
      where: { propertyId },
      include: reviewInclude,
      orderBy: { createdAt: 'desc' },
    });
  }

  async remove(id: string, userId: string, role: string) {
    const review = await this.prisma.review.findUnique({
      where: { id },
    });

    if (!review) {
      throw new NotFoundException('Review not found');
    }

    if (review.userId !== userId && role !== 'ADMIN') {
      throw new ForbiddenException('You can only delete your own review');
    }

    await this.prisma.review.delete({ where: { id } });

    return { message: 'Review deleted' };
  }
}
