import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { JwtGuard } from '../auth/guards/jwt.guard';
import { NotificationsService } from './notifications.service';
import { UpdateEmailPreferencesDto } from './dto/update-email-preferences.dto';
import { UpdateSmsPreferencesDto } from './dto/update-sms-preferences.dto';

@Controller('notifications')
@UseGuards(JwtGuard)
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get('email-preferences')
  getEmailPreferences(@Request() req) {
    return this.notificationsService.getEmailPreferences(req.user.id);
  }

  @Patch('email-preferences')
  updateEmailPreferences(
    @Request() req,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })) dto: UpdateEmailPreferencesDto,
  ) {
    return this.notificationsService.updateEmailPreferences(
      req.user.id,
      dto.emailUpdatesEnabled,
    );
  }

  @Get('sms-preferences')
  getSmsPreferences(@Request() req) {
    return this.notificationsService.getSmsPreferences(req.user.id);
  }

  @Patch('sms-preferences')
  updateSmsPreferences(
    @Request() req,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })) dto: UpdateSmsPreferencesDto,
  ) {
    return this.notificationsService.updateSmsPreferences(
      req.user.id,
      dto.smsNotificationsEnabled,
    );
  }

  @Get()
  findAll(
    @Request() req,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.notificationsService.findAll(req.user.id, {
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('unread-count')
  async unreadCount(@Request() req) {
    const count = await this.notificationsService.unreadCount(req.user.id);
    return { count };
  }

  @Patch(':id/read')
  markAsRead(@Request() req, @Param('id') id: string) {
    return this.notificationsService.markAsRead(id, req.user.id);
  }

  @Post('read-all')
  markAllRead(@Request() req) {
    return this.notificationsService.markAllRead(req.user.id);
  }
}
