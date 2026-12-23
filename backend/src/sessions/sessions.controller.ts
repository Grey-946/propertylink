import {
  Controller,
  Get,
  Delete,
  Param,
  Request,
  UseGuards,
} from '@nestjs/common';

import { SessionsService } from './sessions.service';

import { JwtGuard } from '../auth/guards/jwt.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';

@Controller('sessions')
@UseGuards(JwtGuard, RolesGuard)
export class SessionsController {
  constructor(
    private readonly sessionsService: SessionsService,
  ) {}

  @Get()
  getSessions(@Request() req: any) {
    return this.sessionsService.getUserSessions(
      req.user.sub,
    );
  }

  @Delete('all')
  revokeAll(@Request() req: any) {
    return this.sessionsService.revokeAllSessions(
      req.user.sub,
    );
  }

  @Delete(':id')
  revokeOne(
    @Param('id') id: string,
    @Request() req: any,
  ) {
    return this.sessionsService.revokeSession(
      id,
      req.user.sub,
    );
  }

  @Roles('ADMIN')
  @Delete('admin/:userId')
  revokeUserSessions(@Param('userId') userId: string) {
    return this.sessionsService.revokeAllSessions(userId);
  }
}