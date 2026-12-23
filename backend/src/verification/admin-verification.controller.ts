import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';

import { Role, VerificationStatus } from '@prisma/client';

import { JwtGuard } from '../auth/guards/jwt.guard';
import { RolesGuard } from '../auth/guards/roles.guard';

import { Roles } from '../auth/decorators/roles.decorator';

import { AdminVerificationService } from './admin-verification.service';

import { ReviewVerificationDto } from './dto/review-verification.dto';
import { ListVerificationsQueryDto } from './dto/list-verifications.dto';
import { UpdateCheckIdentityDto } from './dto/update-check-identity.dto';

interface AdminRequest {
  user: {
    sub: string;
    role: Role;
  };
}

@Controller('admin/verifications')
@UseGuards(JwtGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminVerificationController {
  constructor(
    private readonly service: AdminVerificationService,
  ) {}

  @Get()
  findAll(@Query() query: ListVerificationsQueryDto) {
    return this.service.findAll(query.status);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.service.findOne(id);
  }

  @Patch(':id/review')
  beginReview(
    @Param('id') id: string,
    @Req() req: AdminRequest,
  ) {
    return this.service.changeStatus(
      id,
      req.user.sub,
      VerificationStatus.UNDER_REVIEW,
    );
  }

  @Patch(':id/request-changes')
  requestChanges(
    @Param('id') id: string,
    @Body() dto: ReviewVerificationDto,
    @Req() req: AdminRequest,
  ) {
    return this.service.changeStatus(
      id,
      req.user.sub,
      VerificationStatus.RESUBMISSION_REQUIRED,
      dto.reason,
    );
  }

  @Patch(':id/reject')
  reject(
    @Param('id') id: string,
    @Body() dto: ReviewVerificationDto,
    @Req() req: AdminRequest,
  ) {
    return this.service.changeStatus(
      id,
      req.user.sub,
      VerificationStatus.REJECTED,
      dto.reason,
    );
  }

  @Patch(':id/approve')
  approve(
    @Param('id') id: string,
    @Req() req: AdminRequest,
  ) {
    return this.service.changeStatus(
      id,
      req.user.sub,
      VerificationStatus.APPROVED,
    );
  }

  @Patch(':id/revoke')
  revoke(
    @Param('id') id: string,
    @Req() req: AdminRequest,
    @Body() dto: ReviewVerificationDto,
  ) {
    return this.service.revoke(
      id,
      req.user.sub,
      dto?.reason ?? undefined,
    );
  }

  @Patch(':id/checks/:checkType')
  updateCheck(
    @Param('id') id: string,
    @Param('checkType') checkType: 'nida' | 'license',
    @Body() dto: UpdateCheckIdentityDto,
    @Req() req: AdminRequest,
  ) {
    return this.service.updateCheckStatus(
      id,
      req.user.sub,
      checkType,
      dto,
    );
  }
}