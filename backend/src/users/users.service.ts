import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import * as bcrypt from 'bcrypt';
import { CreateUserDto, UpdateUserDto } from '../auth/dto/auth.dto';
import { Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';

const userSelect = {
  id: true,
  fullName: true,
  email: true,
  phone: true,
  role: true,
  isVerified: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(dto: CreateUserDto, actorId?: string) {
    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [{ email: dto.email }, { phone: dto.phone }],
      },
    });

    if (existing) {
      if (existing.email === dto.email) {
        throw new ConflictException('User with this email already exists');
      }
      throw new ConflictException('User with this phone number already exists');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);

    const created = await this.prisma.user.create({
      data: {
        fullName: dto.fullName,
        email: dto.email,
        phone: dto.phone,
        password: hashedPassword,
        role: (dto.role as Role) ?? Role.CUSTOMER,
      },
      select: userSelect,
    });

    await this.audit.log(actorId ?? null, 'ADMIN_USER_CREATED', 'User', created.id, {
      role: created.role,
      email: created.email,
    });

    return created;
  }

  async findByEmail(email: string) {
    return this.prisma.user.findUnique({
      where: { email },
    });
  }

  async findById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        isVerified: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  async findAll() {
    return this.prisma.user.findMany({
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        isVerified: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async update(id: string, dto: UpdateUserDto, actorId?: string) {
    const before = await this.findById(id);

    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        ...(dto.fullName && { fullName: dto.fullName }),
        ...(dto.email && { email: dto.email }),
        ...(dto.phone && { phone: dto.phone }),
        ...(dto.role && { role: dto.role as Role }),
      },
      select: userSelect,
    });

    await this.audit.log(actorId ?? null, 'ADMIN_USER_UPDATED', 'User', id, {
      fields: Object.keys(dto),
      previousRole: before.role,
      role: updated.role,
    });

    return updated;
  }

  async remove(id: string, actorId?: string) {
    const target = await this.findById(id);

    await this.prisma.$transaction(async (tx) => {
      await tx.favorite.deleteMany({
        where: { OR: [{ userId: id }, { property: { ownerId: id } }] },
      });
      await tx.review.deleteMany({
        where: { OR: [{ userId: id }, { property: { ownerId: id } }] },
      });
      await tx.verification.deleteMany({ where: { userId: id } });
      await tx.propertyImage.deleteMany({
        where: { property: { ownerId: id } },
      });
      await tx.property.deleteMany({ where: { ownerId: id } });
      await tx.user.delete({ where: { id } });
    });

    await this.audit.log(actorId ?? null, 'ADMIN_USER_DELETED', 'User', id, {
      email: target.email,
      role: target.role,
    });

    return { message: 'User deleted' };
  }
}
