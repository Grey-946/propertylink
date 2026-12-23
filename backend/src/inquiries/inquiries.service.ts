import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";

import {
  InquiryStatus,
  NotificationType,
  PropertyStatus,
  Role,
} from "@prisma/client";

import { PrismaService } from "../prisma/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";
import { AuditService } from "../audit/audit.service";

import { CreateInquiryDto } from "./dto/create-inquiry.dto";
import { ReplyInquiryDto } from "./dto/reply-inquiry.dto";

// Maximum inquiries a single customer may submit within a rolling hour.
// Frequency restriction to reduce spam without blocking legitimate use.
const INQUIRY_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const INQUIRY_RATE_LIMIT_MAX = 10;

// Window within which a repeat inquiry for the same property is blocked.
const DUPLICATE_INQUIRY_WINDOW_MS = 5 * 60 * 1000;

// Default page size for inquiry lists (replaces the fixed 50-record cap).
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

interface Pagination {
  page?: number;
  limit?: number;
}

function normalizePagination(input: Pagination) {
  const page = Math.max(1, Number(input.page) || 1);
  const limit = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Number(input.limit) || DEFAULT_PAGE_SIZE),
  );
  return { page, limit, skip: (page - 1) * limit };
}

@Injectable()
export class InquiriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  // Customer submits an inquiry about a published property.
  async create(customerId: string, dto: CreateInquiryDto) {
    const customer = await this.prisma.user.findUnique({
      where: { id: customerId },
      select: { accountStatus: true, role: true },
    });

    if (!customer || customer.accountStatus !== "ACTIVE") {
      throw new BadRequestException("Customer account is not eligible");
    }

    const property = await this.prisma.property.findFirst({
      where: {
        id: dto.propertyId,
        status: PropertyStatus.APPROVED,
      },
      select: {
        id: true,
        title: true,
        ownerId: true,
        owner: {
          select: {
            role: true,
            accountStatus: true,
          },
        },
      },
    });

    if (!property) {
      throw new NotFoundException("Published property not found");
    }

    if (
      property.owner.role !== Role.AGENT ||
      property.owner.accountStatus !== "ACTIVE"
    ) {
      throw new BadRequestException("The listing agent is unavailable");
    }

    if (property.ownerId === customerId) {
      throw new BadRequestException(
        "You cannot inquire about your own property",
      );
    }

    // Frequency restriction: block duplicate inquiry for the same property
    // within a short window.
    const recentInquiry = await this.prisma.inquiry.findFirst({
      where: {
        customerId,
        propertyId: property.id,
        createdAt: {
          gte: new Date(Date.now() - DUPLICATE_INQUIRY_WINDOW_MS),
        },
      },
    });

    if (recentInquiry) {
      throw new ConflictException(
        "You recently submitted an inquiry for this property",
      );
    }

    // Frequency restriction: cap inquiries per customer per rolling hour.
    const inquiryCount = await this.prisma.inquiry.count({
      where: {
        customerId,
        createdAt: {
          gte: new Date(Date.now() - INQUIRY_RATE_LIMIT_WINDOW_MS),
        },
      },
    });

    if (inquiryCount >= INQUIRY_RATE_LIMIT_MAX) {
      throw new ConflictException(
        "Inquiry limit reached. Please try again later.",
      );
    }

    const inquiry = await this.prisma.$transaction(async (tx) => {
      const created = await tx.inquiry.create({
        data: {
          propertyId: property.id,
          customerId,
          agentId: property.ownerId,
          message: dto.message.trim(),
          status: InquiryStatus.NEW,
        },
        select: {
          id: true,
          propertyId: true,
          status: true,
          createdAt: true,
        },
      });

      const notification = await tx.notification.create({
        data: {
          userId: property.ownerId,
          type: NotificationType.NEW_INQUIRY,
          title: "New Property Inquiry",
          message:
            `A customer submitted a new inquiry about "${property.title ?? 'your property'}".`,
          inquiryId: created.id,
        },
      });

      // Create email outbox entry if agent has email updates enabled.
      const agent = await tx.user.findUnique({
        where: { id: property.ownerId },
        select: { emailUpdatesEnabled: true },
      });

      if (agent?.emailUpdatesEnabled) {
        await tx.emailOutbox.create({
          data: { notificationId: notification.id },
        });
      }

      await tx.smsOutbox.create({
        data: { notificationId: notification.id },
      });

      return created;
    });

    await this.audit.log(
      customerId,
      "INQUIRY_CREATED",
      "Inquiry",
      inquiry.id,
      { propertyId: property.id, agentId: property.ownerId },
    );

    return inquiry;
  }

  // Customer views their own inquiries (paginated).
  async findCustomerInquiries(customerId: string, pagination: Pagination = {}) {
    const { page, limit, skip } = normalizePagination(pagination);

    const [items, total] = await Promise.all([
      this.prisma.inquiry.findMany({
        where: { customerId },
        select: {
          id: true,
          propertyId: true,
          message: true,
          reply: true,
          status: true,
          createdAt: true,
          repliedAt: true,
          property: {
            select: { title: true, region: true, district: true },
          },
        },
        orderBy: { createdAt: "desc" },
        take: limit,
        skip,
      }),
      this.prisma.inquiry.count({ where: { customerId } }),
    ]);

    return { items, page, limit, total, totalPages: Math.ceil(total / limit) };
  }

  // Agent views inquiries for their listings (paginated).
  async findAgentInquiries(
    agentId: string,
    pagination: Pagination = {},
  ) {
    const { page, limit, skip } = normalizePagination(pagination);

    const [items, total] = await Promise.all([
      this.prisma.inquiry.findMany({
        where: { agentId },
        select: {
          id: true,
          propertyId: true,
          message: true,
          reply: true,
          status: true,
          createdAt: true,
          repliedAt: true,
          property: {
            select: { title: true, region: true, district: true },
          },
          customer: {
            select: { id: true, fullName: true, phone: true, email: true },
          },
        },
        orderBy: { createdAt: "desc" },
        take: limit,
        skip,
      }),
      this.prisma.inquiry.count({ where: { agentId } }),
    ]);

    return { items, page, limit, total, totalPages: Math.ceil(total / limit) };
  }

  // Customer closes their own inquiry (or agent closes a reply they sent).
  async close(inquiryId: string, userId: string) {
    const updated = await this.prisma.inquiry.updateMany({
      where: {
        id: inquiryId,
        status: { in: [InquiryStatus.NEW, InquiryStatus.REPLIED] },
        OR: [{ customerId: userId }, { agentId: userId }],
      },
      data: {
        status: InquiryStatus.CLOSED,
      },
    });

    if (updated.count !== 1) {
      throw new NotFoundException(
        "An open inquiry belonging to you was not found",
      );
    }

    await this.audit.log(
      userId,
      "INQUIRY_CLOSED",
      "Inquiry",
      inquiryId,
      {},
    );

    return {
      id: inquiryId,
      status: InquiryStatus.CLOSED,
      message: "Inquiry closed successfully",
    };
  }

  // Agent replies to an inquiry they own.
  async reply(inquiryId: string, agentId: string, dto: ReplyInquiryDto) {
    const inquiry = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.inquiry.updateMany({
        where: {
          id: inquiryId,
          agentId,
          status: InquiryStatus.NEW,
          agent: {
            role: Role.AGENT,
            accountStatus: "ACTIVE",
          },
        },
        data: {
          reply: dto.reply.trim(),
          status: InquiryStatus.REPLIED,
          repliedAt: new Date(),
        },
      });

      if (updated.count !== 1) {
        throw new NotFoundException(
          "An eligible unanswered inquiry was not found",
        );
      }

      const target = await tx.inquiry.findUnique({
        where: { id: inquiryId },
        select: {
          id: true,
          customerId: true,
          propertyId: true,
          message: true,
          reply: true,
          status: true,
          createdAt: true,
          repliedAt: true,
        },
      });

      const notification = await tx.notification.create({
        data: {
          userId: target?.customerId ?? "",
          type: NotificationType.INQUIRY_REPLY,
          title: "Agent Replied",
          message:
            `An agent has replied to your property inquiry.`,
          inquiryId: target?.id ?? inquiryId,
        },
      });

      // Create email outbox entry if customer has email updates enabled.
      const customer = await tx.user.findUnique({
        where: { id: target?.customerId ?? "" },
        select: { emailUpdatesEnabled: true },
      });

      if (customer?.emailUpdatesEnabled) {
        await tx.emailOutbox.create({
          data: { notificationId: notification.id },
        });
      }

      await tx.smsOutbox.create({
        data: { notificationId: notification.id },
      });

      return target;
    });

    await this.audit.log(
      agentId,
      "INQUIRY_REPLIED",
      "Inquiry",
      inquiryId,
      { customerId: inquiry?.customerId, propertyId: inquiry?.propertyId },
    );

    return {
      id: inquiryId,
      propertyId: inquiry?.propertyId,
      message: inquiry?.message,
      reply: inquiry?.reply,
      status: InquiryStatus.REPLIED,
      createdAt: inquiry?.createdAt,
      repliedAt: inquiry?.repliedAt,
    };
  }
}
