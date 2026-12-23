import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from "@nestjs/common";

import { AuthGuard } from "@nestjs/passport";

import {
  IsString,
  Length,
} from "class-validator";

import { EmailAdminService } from "./email-admin.service";

// ==========================================
// VALIDATE RECONCILIATION REQUEST
// ==========================================

class CloseEmailJobDto {
  @IsString()
  @Length(20, 500)
  reason!: string;
}

// ==========================================
// AUTHENTICATED REQUEST TYPE
// ==========================================

interface AdminRequest {
  user: {
    id: string;
  };
}

// ==========================================
// ADMIN EMAIL CONTROLLER
// ==========================================

@Controller("admin/email")
@UseGuards(AuthGuard("jwt"))
export class EmailAdminController {
  constructor(
    private readonly emailAdminService:
      EmailAdminService,
  ) {}

  // ==========================================
  // GET EMAIL STATISTICS
  // ==========================================

  @Get("statistics")
  getStatistics(
    @Req() request: AdminRequest,
  ) {
    return this.emailAdminService.getStatistics(
      request.user.id,
    );
  }

  // ==========================================
  // GET JOBS REQUIRING REVIEW
  // ==========================================

  @Get("review")
  getReviewQueue(
    @Req() request: AdminRequest,
    @Query("take") take?: string,
  ) {
    const parsed = take
      ? Number(take)
      : 20;

    const limit = Number.isFinite(parsed)
      ? Math.min(
          Math.max(
            Math.trunc(parsed),
            1,
          ),
          50,
        )
      : 20;

    return this.emailAdminService.getReviewQueue(
      request.user.id,
      limit,
    );
  }

  // ==========================================
  // GET SINGLE EMAIL JOB
  // ==========================================

  @Get("jobs/:id")
  getJob(
    @Req() request: AdminRequest,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.emailAdminService.getJob(
      request.user.id,
      id,
    );
  }

  // ==========================================
  // CLOSE JOB WITHOUT RESENDING
  // ==========================================

  @Post("jobs/:id/close")
  closeJob(
    @Req() request: AdminRequest,

    @Param("id", ParseUUIDPipe)
    id: string,

    @Body(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    )
    body: CloseEmailJobDto,
  ) {
    return this.emailAdminService.closeWithoutResending(
      request.user.id,
      id,
      body.reason,
    );
  }

  // ==========================================
  // GET AUDIT HISTORY
  // ==========================================

  @Get("jobs/:id/audit")
  getAuditHistory(
    @Req() request: AdminRequest,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.emailAdminService.getAuditHistory(
      request.user.id,
      id,
    );
  }
}
