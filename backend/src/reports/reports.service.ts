import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ReportStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';
import { CreateReportDto } from './dto/create-report.dto';

const reportInclude = {
  reporter: { select: { id: true, fullName: true, email: true } },
  property: {
    select: {
      id: true,
      title: true,
      status: true,
      price: true,
      region: true,
      ownerId: true,
    },
  },
} satisfies Prisma.ReportInclude;

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  async create(reporterId: string, dto: CreateReportDto) {
    const property = await this.prisma.property.findUnique({
      where: { id: dto.propertyId },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    if (property.ownerId === reporterId) {
      throw new BadRequestException('You cannot report your own property');
    }

    const pending = await this.prisma.report.findFirst({
      where: {
        reporterId,
        propertyId: dto.propertyId,
        status: ReportStatus.PENDING,
      },
    });

    if (pending) {
      throw new ConflictException(
        'You already have a pending report for this property',
      );
    }

    const report = await this.prisma.report.create({
      data: {
        reporterId,
        propertyId: dto.propertyId,
        reason: dto.reason,
        details: dto.details,
      },
      include: reportInclude,
    });

    await this.audit.log(reporterId, 'REPORT_CREATED', 'Report', report.id, {
      propertyId: dto.propertyId,
      reason: dto.reason,
    });

    await this.notifications.notify(
      reporterId,
      'Report received',
      'Thanks — our moderation team will review this listing.',
    );

    return report;
  }

  async listMine(reporterId: string) {
    return this.prisma.report.findMany({
      where: { reporterId },
      include: reportInclude,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async listAll(status?: ReportStatus) {
    return this.prisma.report.findMany({
      where: status ? { status } : undefined,
      include: reportInclude,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async updateStatus(id: string, status: ReportStatus, actorId: string) {
    const existing = await this.prisma.report.findUnique({ where: { id } });

    if (!existing) {
      throw new NotFoundException('Report not found');
    }

    const updated = await this.prisma.report.update({
      where: { id },
      data: { status },
      include: reportInclude,
    });

    await this.audit.log(actorId, 'REPORT_STATUS_UPDATED', 'Report', id, {
      propertyId: existing.propertyId,
      status,
    });

    await this.notifications.notify(
      existing.reporterId,
      'Report update',
      `Your report on a listing was marked as ${status.toLowerCase()}.`,
    );

    return updated;
  }
}
