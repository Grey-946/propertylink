import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";

import { Role } from "@prisma/client";

import { JwtGuard } from "../auth/guards/jwt.guard";
import { RolesGuard } from "../auth/guards/roles.guard";
import { Roles } from "../auth/decorators/roles.decorator";

import { InquiriesService } from "./inquiries.service";
import { CreateInquiryDto } from "./dto/create-inquiry.dto";
import { ReplyInquiryDto } from "./dto/reply-inquiry.dto";

interface AuthenticatedRequest {
  user: {
    sub: string;
    role: Role;
  };
}

@Controller("inquiries")
@UseGuards(JwtGuard, RolesGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
export class InquiriesController {
  constructor(private readonly inquiriesService: InquiriesService) {}

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateInquiryDto) {
    return this.inquiriesService.create(req.user.sub, dto);
  }

  @Get("my")
  getMyInquiries(
    @Req() req: AuthenticatedRequest,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.inquiriesService.findCustomerInquiries(req.user.sub, {
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get("agent")
  @Roles(Role.AGENT)
  getAgentInquiries(
    @Req() req: AuthenticatedRequest,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.inquiriesService.findAgentInquiries(req.user.sub, {
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Patch(":id/close")
  close(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    return this.inquiriesService.close(id, req.user.sub);
  }

  @Patch(":id/reply")
  @Roles(Role.AGENT)
  reply(
    @Param("id") id: string,
    @Req() req: AuthenticatedRequest,
    @Body() dto: ReplyInquiryDto,
  ) {
    return this.inquiriesService.reply(id, req.user.sub, dto);
  }
}