/// <reference types="multer" />

import {
  Body,
  Controller,
  Get,
  Post,
  Param,
  Patch,
  Query,
  Req,
  StreamableFile,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { createReadStream } from 'node:fs';
import { extname } from 'node:path';
import { VerificationService } from './verification.service';
import { UploadDocumentDto } from './dto/upload-document.dto';
import { UpdateVerificationStatusDto } from './dto/update-verification-status.dto';
import { UpdateCheckStatusDto } from './dto/update-check-status.dto';
import { ListVerificationsQueryDto } from './dto/list-verifications.dto';
import { JwtGuard } from '../auth/guards/jwt.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '@prisma/client';

interface AuthRequest {
  user: {
    sub: string;
    role: Role;
  };
}

@Controller('verification')
export class VerificationController {
  constructor(
    private readonly verificationService: VerificationService,
  ) {}

  @Post('submit')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.AGENT)
  submit(@Req() req: AuthRequest) {
    return this.verificationService.submit(
      req.user.sub,
    );
  }

  @Post('resubmit')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.AGENT)
  resubmit(@Req() req: AuthRequest) {
    return this.verificationService.resubmit(req.user.sub);
  }

  @Get('documents/:documentId')
  @UseGuards(JwtGuard)
  async downloadDocument(
    @Param('documentId') documentId: string,
    @Req() req: AuthRequest,
  ) {
    const { filePath, documentType } =
      await this.verificationService.getDocumentForDownload(
        documentId,
        req.user.sub,
        req.user.role,
      );

    const ext = extname(filePath).toLowerCase();
    const contentType =
      ext === '.pdf'
        ? 'application/pdf'
        : ext === '.png'
          ? 'image/png'
          : 'image/jpeg';

    return new StreamableFile(createReadStream(filePath), {
      type: contentType,
      disposition: `attachment; filename="verification-${documentType.toLowerCase()}${ext}"`,
    });
  }

  @Post('documents')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.AGENT)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: {
        fileSize: 5 * 1024 * 1024,
        files: 1,
      },
    }),
  )
  upload(
    @Req() req: AuthRequest,
    @Body() dto: UploadDocumentDto,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.verificationService.uploadDocument(
      req.user.sub,
      dto.documentType,
      file,
    );
  }

  @Get('status')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.AGENT)
  getStatus(@Req() req: AuthRequest) {
    return this.verificationService.getStatus(
      req.user.sub,
    );
  }

  @Get('public/agents')
  findApprovedAgents() {
    return this.verificationService.findApprovedAgents();
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles('ADMIN')
  @Get()
  findAll(@Query() query: ListVerificationsQueryDto) {
    return this.verificationService.findAll(query.status);
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles('ADMIN')
  @Get(':id')
  findOneAdmin(@Param('id') id: string, @Req() req: AuthRequest) {
    return this.verificationService.findOne(id, req.user.sub, req.user.role);
  }

  @UseGuards(JwtGuard)
  @Get(':id')
  findOne(@Param('id') id: string, @Req() req: AuthRequest) {
    return this.verificationService.findOne(id, req.user.sub, req.user.role);
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles('ADMIN')
  @Get(':id/history')
  findHistory(@Param('id') id: string) {
    return this.verificationService.findHistory(id);
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles('ADMIN')
  @Patch(':id/status')
  updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateVerificationStatusDto,
    @Req() req: AuthRequest,
  ) {
    return this.verificationService.updateStatus(id, dto, req.user.sub);
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles('ADMIN')
  @Patch(':id/checks/:checkType')
  updateCheckStatus(
    @Param('id') id: string,
    @Param('checkType') checkType: 'nida' | 'license' | 'legal',
    @Body() dto: UpdateCheckStatusDto,
    @Req() req: AuthRequest,
  ) {
    return this.verificationService.updateCheckStatus(
      id,
      checkType,
      dto,
      req.user.sub,
    );
  }
}