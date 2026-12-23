import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { LeadsService } from '../leads/leads.service';

type MessageBroadcaster = (
  conversationId: string,
  message: unknown,
  otherUserId: string,
) => void;

const participantSelect = { id: true, fullName: true, role: true } as const;

const messageInclude = {
  sender: { select: participantSelect },
} as const;

@Injectable()
export class ChatService {
  private broadcaster: MessageBroadcaster | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
    private readonly leadsService: LeadsService,
  ) {}

  setMessageBroadcaster(broadcaster: MessageBroadcaster) {
    this.broadcaster = broadcaster;
  }

  async createConversation(
    customerId: string,
    agentId: string,
    propertyId?: string,
  ) {
    if (customerId === agentId) {
      throw new BadRequestException(
        'You cannot start a conversation with yourself',
      );
    }

    const agent = await this.prisma.user.findUnique({
      where: { id: agentId },
    });
    if (!agent) {
      throw new NotFoundException('Agent not found');
    }
    if (agent.role === 'CUSTOMER') {
      throw new BadRequestException('Target user is not an agent');
    }

    if (propertyId) {
      const property = await this.prisma.property.findUnique({
        where: { id: propertyId },
      });
      if (!property) {
        throw new NotFoundException('Property not found');
      }
    }

    const existing = await this.prisma.conversation.findUnique({
      where: { customerId_agentId: { customerId, agentId } },
    });
    if (existing) {
      if (!existing.propertyId && propertyId) {
        await this.leadsService.recordLeadFromConversation(
          customerId,
          agentId,
          propertyId,
        );
      }
      return existing;
    }

    const conversation = await this.prisma.conversation.create({
      data: { customerId, agentId, propertyId: propertyId ?? null },
    });

    await this.leadsService.recordLeadFromConversation(
      customerId,
      agentId,
      propertyId,
    );

    return conversation;
  }

  async listConversations(userId: string) {
    const conversations = await this.prisma.conversation.findMany({
      where: { OR: [{ customerId: userId }, { agentId: userId }] },
      include: {
        customer: { select: participantSelect },
        agent: { select: participantSelect },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          include: messageInclude,
        },
        _count: {
          select: {
            messages: {
              where: { isRead: false, senderId: { not: userId } },
            },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    return conversations.map((conversation) => {
      const { messages, _count, ...rest } = conversation;
      return {
        ...rest,
        lastMessage: messages[0] ?? null,
        unreadCount: _count.messages,
      };
    });
  }

  async getMessages(conversationId: string, userId: string) {
    await this.assertParticipant(conversationId, userId);

    return this.prisma.message.findMany({
      where: { conversationId },
      include: messageInclude,
      orderBy: { createdAt: 'asc' },
    });
  }

  async sendMessage(conversationId: string, senderId: string, content: string) {
    const conversation = await this.assertParticipant(conversationId, senderId);

    const trimmed = content.trim();
    if (!trimmed) {
      throw new BadRequestException('Message content is required');
    }

    const message = await this.prisma.message.create({
      data: { conversationId, senderId, content: trimmed },
      include: messageInclude,
    });

    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });

    const otherUserId =
      conversation.customerId === senderId
        ? conversation.agentId
        : conversation.customerId;

    await this.notificationsService.notify(
      otherUserId,
      'New message',
      `${message.sender.fullName}: ${trimmed.slice(0, 80)}${trimmed.length > 80 ? '…' : ''}`,
    );

    this.broadcaster?.(conversationId, message, otherUserId);

    return message;
  }

  async markRead(conversationId: string, userId: string) {
    await this.assertParticipant(conversationId, userId);

    const result = await this.prisma.message.updateMany({
      where: {
        conversationId,
        senderId: { not: userId },
        isRead: false,
      },
      data: { isRead: true },
    });

    return { updated: result.count };
  }

  async isParticipant(conversationId: string, userId: string) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { customerId: true, agentId: true },
    });

    return (
      !!conversation &&
      (conversation.customerId === userId || conversation.agentId === userId)
    );
  }

  async getPartnerIds(userId: string): Promise<string[]> {
    const conversations = await this.prisma.conversation.findMany({
      where: { OR: [{ customerId: userId }, { agentId: userId }] },
      select: { customerId: true, agentId: true },
    });

    return [
      ...new Set(
        conversations.map((c) =>
          c.customerId === userId ? c.agentId : c.customerId,
        ),
      ),
    ];
  }

  private async assertParticipant(conversationId: string, userId: string) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
    });

    if (!conversation) {
      throw new NotFoundException('Conversation not found');
    }

    if (conversation.customerId !== userId && conversation.agentId !== userId) {
      throw new ForbiddenException(
        'You are not a participant in this conversation',
      );
    }

    return conversation;
  }
}
