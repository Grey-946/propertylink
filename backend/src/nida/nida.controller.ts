import {
  Controller,
  Post,
  Body,
  Get,
  UseGuards,
  Req,
  Query,
  BadRequestException,
  HttpCode,
} from '@nestjs/common';
import { NidaService } from './nida.service';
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

interface VerifyNidaDto {
  nidaNumber: string;
  fullName: string;
  dateOfBirth?: string;
}

@Controller('nida')
export class NidaController {
  constructor(private readonly nida: NidaService) {}

  @Post('verify')
  @HttpCode(200)
  @UseGuards(JwtGuard)
  async verify(
    @Req() req: AuthRequest,
    @Body() dto: VerifyNidaDto,
  ) {
    if (!dto.nidaNumber || !dto.fullName) {
      throw new BadRequestException('nidaNumber and fullName are required');
    }

    return this.nida.recordNidaVerification(
      req.user.sub,
      dto.nidaNumber,
      dto.fullName,
      dto.dateOfBirth,
    );
  }

  @Get('config')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.ADMIN)
  config(@Query('masked') masked?: string) {
    return {
      enabled: !!process.env.NIDA_API_URL && !!process.env.NIDA_API_KEY,
      hasApiKey: Boolean(process.env.NIDA_API_KEY),
      timeoutMs: Number(process.env.NIDA_TIMEOUT_MS) || 10000,
    };
  }
}
