import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtGuard } from '../auth/guards/jwt.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { PaymentsService } from './payments.service';
import { CheckoutDto } from './dto/checkout.dto';

@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @UseGuards(JwtGuard, RolesGuard)
  @Roles('AGENT', 'ADMIN')
  @Post('checkout')
  checkout(@Body() dto: CheckoutDto, @Request() req) {
    return this.paymentsService.checkout(req.user.id, dto);
  }

  @UseGuards(JwtGuard)
  @Get('me')
  listMine(@Request() req) {
    return this.paymentsService.listMine(req.user.id);
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles('ADMIN')
  @Get()
  listAll(@Query('status') status?: string) {
    return this.paymentsService.listAll(status);
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles('ADMIN')
  @Post(':id/confirm')
  confirm(@Param('id') id: string, @Request() req) {
    return this.paymentsService.confirmPayment(id, req.user.id);
  }
}
