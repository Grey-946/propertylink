import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { CreateFavoriteDto } from './dto/create-favorite.dto';

const favoriteInclude = {
  property: {
    include: {
      owner: {
        select: {
          fullName: true,
          phone: true,
        },
      },
      images: true,
    },
  },
} satisfies Prisma.FavoriteInclude;

@Injectable()
export class FavoritesService {
  constructor(private prisma: PrismaService) {}

  async create(userId: string, dto: CreateFavoriteDto) {
    const property = await this.prisma.property.findUnique({
      where: { id: dto.propertyId },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    try {
      return await this.prisma.favorite.create({
        data: { userId, propertyId: dto.propertyId },
        include: favoriteInclude,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Property already in favorites');
      }
      throw error;
    }
  }

  async findMine(userId: string) {
    return this.prisma.favorite.findMany({
      where: { userId },
      include: favoriteInclude,
    });
  }

  async remove(id: string, userId: string) {
    const favorite = await this.prisma.favorite.findUnique({
      where: { id },
    });

    if (!favorite) {
      throw new NotFoundException('Favorite not found');
    }

    if (favorite.userId !== userId) {
      throw new ForbiddenException('Not your favorite');
    }

    await this.prisma.favorite.delete({ where: { id } });

    return { message: 'Removed from favorites' };
  }
}
