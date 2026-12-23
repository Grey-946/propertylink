import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from "@nestjs/common";

import { JwtGuard } from "../auth/guards/jwt.guard";

import {
  PhoneVerificationService,
} from "./phone-verification.service";

import {
  StartPhoneVerificationDto,
} from "./dto/start-phone-verification.dto";

import {
  CheckPhoneVerificationDto,
} from "./dto/check-phone-verification.dto";

interface AuthenticatedRequest {
  user: {
    sub: string;
  };
}

@Controller("phone-verification")
@UseGuards(JwtGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
export class PhoneVerificationController {
  constructor(
    private readonly service:
      PhoneVerificationService,
  ) {}

  @Get("status")
  getStatus(
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.getStatus(
      req.user.sub,
    );
  }

  @Post("start")
  start(
    @Req() req: AuthenticatedRequest,
    @Body() dto: StartPhoneVerificationDto,
  ) {
    return this.service.start(
      req.user.sub,
    );
  }

  @Post("check")
  check(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CheckPhoneVerificationDto,
  ) {
    return this.service.check(
      req.user.sub,
      dto.code,
    );
  }
}