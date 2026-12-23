import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { LeadStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuditService } from '../audit/audit.service';

const leadInclude = {
  customer: { select: { id: true, fullName: true, email: true, phone: true } },
  property: {
    select: {
      id: true,
      title: true,
      price: true,
      region: true,
      district: true,
      ward: true,
      status: true,
      images: { take: 1 },
    },
  },
} as const;

@Injectable()
export class LeadsService {
  private readonly logger = new Logger(LeadsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Record (or reuse) a lead for a customer enquiry about a property.
   * A closed/lost lead does not block a fresh enquiry later.
   */
  async recordLead(customerId: string, agentId: string, propertyId: string) {
    const existing = await this.prisma.lead.findFirst({
      where: { customerId, agentId, propertyId },
      orderBy: { createdAt: 'desc' },
    });

    if (
      existing &&
      existing.status !== LeadStatus.CLOSED &&
      existing.status !== LeadStatus.LOST
    ) {
      return existing;
    }

    const lead = await this.prisma.lead.create({
      data: { customerId, agentId, propertyId },
    });

    const property = await this.prisma.property.findUnique({
      where: { id: propertyId },
      select: { title: true },
    });

    await this.notifications.notify(
      agentId,
      'New lead',
      `A customer enquired about "${property?.title ?? 'your property'}".`,
    );

    return lead;
  }

  /** Hook used by chat: never let lead tracking break messaging. */
  async recordLeadFromConversation(
    customerId: string,
    agentId: string,
    propertyId?: string | null,
  ) {
    if (!propertyId) return null;
    try {
      return await this.recordLead(customerId, agentId, propertyId);
    } catch (error) {
      this.logger.error(
        'Failed to record lead from conversation',
        error instanceof Error ? error.stack : String(error),
      );
      return null;
    }
  }

  async createFromProperty(customerId: string, propertyId: string) {
    const property = await this.prisma.property.findUnique({
      where: { id: propertyId },
    });

    if (!property) {
      throw new NotFoundException('Property not found');
    }

    if (property.ownerId === customerId) {
      throw new BadRequestException(
        'You cannot create a lead on your own property',
      );
    }

    return this.recordLead(customerId, property.ownerId, propertyId);
  }

  async listForAgent(agentId: string, status?: LeadStatus) {
    return this.prisma.lead.findMany({
      where: { agentId, ...(status ? { status } : {}) },
      include: leadInclude,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async listForCustomer(customerId: string) {
    return this.prisma.lead.findMany({
      where: { customerId },
      include: leadInclude,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async update(id: string, agentId: string, status: LeadStatus, notes?: string) {
    const lead = await this.prisma.lead.findUnique({ where: { id } });

    if (!lead) {
      throw new NotFoundException('Lead not found');
    }

    if (lead.agentId !== agentId) {
      throw new ForbiddenException('This lead belongs to another agent');
    }

    const updated = await this.prisma.lead.update({
      where: { id },
      data: { status, ...(notes !== undefined ? { notes } : {}) },
      include: leadInclude,
    });

    await this.audit.log(agentId, 'LEAD_STATUS_UPDATED', 'Lead', id, { status });

    await this.notifications.notify(
      lead.customerId,
      'Enquiry update',
      `Your enquiry status is now ${status.toLowerCase().replace('_', ' ')}.`,
    );

    return updated;
  }

  async statsForAgent(agentId: string) {
    const leads = await this.prisma.lead.findMany({
      where: { agentId },
      select: { status: true },
    });

    const byStatus = Object.fromEntries(
      Object.values(LeadStatus).map((s) => [s, 0]),
    ) as Record<LeadStatus, number>;

    for (const lead of leads) {
      byStatus[lead.status] += 1;
    }

    const total = leads.length;
    const closed = byStatus[LeadStatus.CLOSED];

    return {
      total,
      byStatus,
      newLeads: byStatus[LeadStatus.NEW],
      contacted: byStatus[LeadStatus.CONTACTED],
      closedLeads: closed,
      lostLeads: byStatus[LeadStatus.LOST],
      // Percent of all leads that reached CLOSED, 1 decimal place.
      conversionRate: total ? Math.round((closed / total) * 1000) / 10 : 0,
    };
  }
}
