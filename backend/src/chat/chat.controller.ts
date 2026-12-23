import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtGuard } from '../auth/guards/jwt.guard';
import { ChatService } from './chat.service';
import { CreateConversationDto } from './dto/create-conversation.dto';
import { SendMessageDto } from './dto/send-message.dto';

@Controller('chat')
@UseGuards(JwtGuard)
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post('conversations')
  createConversation(
    @Request() req,
    @Body() dto: CreateConversationDto,
  ) {
    return this.chatService.createConversation(
      req.user.id,
      dto.agentId,
      dto.propertyId,
    );
  }

  @Get('conversations')
  listConversations(@Request() req) {
    return this.chatService.listConversations(req.user.id);
  }

  @Get('conversations/:id/messages')
  getMessages(@Request() req, @Param('id') id: string) {
    return this.chatService.getMessages(id, req.user.id);
  }

  @Post('conversations/:id/messages')
  sendMessage(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.chatService.sendMessage(id, req.user.id, dto.content);
  }

  @Post('conversations/:id/read')
  markRead(@Request() req, @Param('id') id: string) {
    return this.chatService.markRead(id, req.user.id);
  }
}
