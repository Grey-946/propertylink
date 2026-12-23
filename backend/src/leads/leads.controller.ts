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
} from '@nestjs/common';
import { LeadStatus } from '@prisma/client';
import { JwtGuard } from '../auth/guards/jwt.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { LeadsService } from './leads.service';
import { CreateLeadDto } from './dto/create-lead.dto';
import { UpdateLeadDto } from './dto/update-lead.dto';

@Controller('leads')
@UseGuards(JwtGuard)
export class LeadsController {
  constructor(private readonly leadsService: LeadsService) {}

  @Post()
  create(@Body() dto: CreateLeadDto, @Request() req) {
    return this.leadsService.createFromProperty(req.user.id, dto.propertyId);
  }

  @UseGuards(RolesGuard)
  @Roles('AGENT', 'ADMIN')
  @Get('agent')
  listForAgent(
    @Request() req,
    @Query('status') status?: LeadStatus,
  ) {
    return this.leadsService.listForAgent(req.user.id, status);
  }

  @Get('customer')
  listForCustomer(@Request() req) {
    return this.leadsService.listForCustomer(req.user.id);
  }

  @UseGuards(RolesGuard)
  @Roles('AGENT', 'ADMIN')
  @Get('stats')
  stats(@Request() req) {
    return this.leadsService.statsForAgent(req.user.id);
  }

  @UseGuards(RolesGuard)
  @Roles('AGENT', 'ADMIN')
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateLeadDto,
    @Request() req,
  ) {
    return this.leadsService.update(id, req.user.id, dto.status, dto.notes);
  }
}
