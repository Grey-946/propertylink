import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateAmenityDto } from './dto/create-amenity.dto';

@Injectable()
export class AmenitiesService {
  constructor(private readonly prisma: PrismaService) {}

  async list() {
    return this.prisma.amenity.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { properties: true } } },
    });
  }

  async create(dto: CreateAmenityDto) {
    const name = dto.name.trim();
    const existing = await this.prisma.amenity.findFirst({
      where: { name: { equals: name, mode: 'insensitive' } },
    });
    if (existing) return existing;
    return this.prisma.amenity.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }

  async remove(id: string) {
    const existing = await this.prisma.amenity.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Amenity not found');
    }
    await this.prisma.amenity.delete({ where: { id } });
    return { deleted: true, id };
  }
}
