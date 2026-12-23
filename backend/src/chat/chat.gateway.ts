import { Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { ChatService } from './chat.service';

interface SocketUser {
  id: string;
  role: string;
}

@WebSocketGateway({
  cors: {
    origin: process.env.APP_URL ?? 'http://localhost:3000',
    credentials: true,
  },
})
@Injectable()
export class ChatGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(ChatGateway.name);
  private readonly socketCounts = new Map<string, number>();

  constructor(
    private readonly chatService: ChatService,
    private readonly jwtService: JwtService,
  ) {}

  afterInit() {
    this.chatService.setMessageBroadcaster(
      (conversationId, message, otherUserId) => {
        this.server
          .to(`conversation:${conversationId}`)
          .emit('receive_message', message);
        this.server
          .to(`user:${otherUserId}`)
          .emit('new_message', { conversationId, message });
      },
    );
  }

  async handleConnection(client: Socket) {
    try {
      const token = (
        client.handshake.auth as { token?: string } | undefined
      )?.token;
      if (!token) {
        throw new Error('Missing token');
      }

      const payload = await this.jwtService.verifyAsync(token);
      if (payload?.type !== 'access' || !payload?.sub) {
        throw new Error('Invalid token');
      }

      const user: SocketUser = { id: payload.sub, role: payload.role };
      client.data.user = user;
      await client.join(`user:${user.id}`);

      const count = (this.socketCounts.get(user.id) ?? 0) + 1;
      this.socketCounts.set(user.id, count);

      if (count === 1) {
        const partners = await this.chatService.getPartnerIds(user.id);
        for (const partnerId of partners) {
          this.server
            .to(`user:${partnerId}`)
            .emit('presence', { userId: user.id, online: true });
        }
      }
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) {
    const user = client.data.user as SocketUser | undefined;
    if (!user) {
      return;
    }

    const count = (this.socketCounts.get(user.id) ?? 1) - 1;
    if (count > 0) {
      this.socketCounts.set(user.id, count);
      return;
    }

    this.socketCounts.delete(user.id);
    void this.chatService
      .getPartnerIds(user.id)
      .then((partners) => {
        for (const partnerId of partners) {
          this.server
            .to(`user:${partnerId}`)
            .emit('presence', { userId: user.id, online: false });
        }
      })
      .catch((error) => {
        this.logger.error(
          'Failed to broadcast offline presence',
          error instanceof Error ? error.stack : String(error),
        );
      });
  }

  @SubscribeMessage('join_conversation')
  async handleJoin(
    @MessageBody() data: { conversationId: string },
    @ConnectedSocket() client: Socket,
  ) {
    const user = this.requireUser(client);
    if (!user || !data?.conversationId) {
      return;
    }

    if (await this.chatService.isParticipant(data.conversationId, user.id)) {
      await client.join(`conversation:${data.conversationId}`);
      client.emit('joined_conversation', {
        conversationId: data.conversationId,
      });
    } else {
      client.emit('error_message', {
        message: 'You are not a participant in this conversation',
      });
    }
  }

  @SubscribeMessage('leave_conversation')
  async handleLeave(
    @MessageBody() data: { conversationId: string },
    @ConnectedSocket() client: Socket,
  ) {
    if (data?.conversationId) {
      await client.leave(`conversation:${data.conversationId}`);
    }
  }

  @SubscribeMessage('send_message')
  async handleSend(
    @MessageBody() data: { conversationId: string; content: string },
    @ConnectedSocket() client: Socket,
  ) {
    const user = this.requireUser(client);
    if (!user || !data?.conversationId) {
      return;
    }

    try {
      if (
        !(await this.chatService.isParticipant(data.conversationId, user.id))
      ) {
        client.emit('error_message', {
          message: 'You are not a participant in this conversation',
        });
        return;
      }

      await client.join(`conversation:${data.conversationId}`);
      await this.chatService.sendMessage(
        data.conversationId,
        user.id,
        data.content ?? '',
      );
    } catch (error) {
      client.emit('error_message', {
        message:
          error instanceof Error ? error.message : 'Could not send message',
      });
    }
  }

  @SubscribeMessage('typing')
  async handleTyping(
    @MessageBody() data: { conversationId: string },
    @ConnectedSocket() client: Socket,
  ) {
    await this.relayTyping(data, client, true);
  }

  @SubscribeMessage('stop_typing')
  async handleStopTyping(
    @MessageBody() data: { conversationId: string },
    @ConnectedSocket() client: Socket,
  ) {
    await this.relayTyping(data, client, false);
  }

  @SubscribeMessage('mark_read')
  async handleMarkRead(
    @MessageBody() data: { conversationId: string },
    @ConnectedSocket() client: Socket,
  ) {
    const user = this.requireUser(client);
    if (!user || !data?.conversationId) {
      return;
    }

    try {
      const { updated } = await this.chatService.markRead(
        data.conversationId,
        user.id,
      );
      this.server
        .to(`conversation:${data.conversationId}`)
        .emit('messages_read', {
          conversationId: data.conversationId,
          readerId: user.id,
          updated,
        });
    } catch (error) {
      client.emit('error_message', {
        message:
          error instanceof Error ? error.message : 'Could not mark as read',
      });
    }
  }

  private requireUser(client: Socket): SocketUser | null {
    return (client.data.user as SocketUser | undefined) ?? null;
  }

  private async relayTyping(
    data: { conversationId: string },
    client: Socket,
    isTyping: boolean,
  ) {
    const user = this.requireUser(client);
    if (!user || !data?.conversationId) {
      return;
    }

    if (await this.chatService.isParticipant(data.conversationId, user.id)) {
      this.server
        .to(`conversation:${data.conversationId}`)
        .except(client.id)
        .emit('typing', {
          conversationId: data.conversationId,
          senderId: user.id,
          isTyping,
        });
    }
  }
}
