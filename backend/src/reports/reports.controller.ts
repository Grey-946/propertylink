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
import { ReportStatus } from '@prisma/client';
import { JwtGuard } from '../auth/guards/jwt.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ReportsService } from './reports.service';
import { CreateReportDto } from './dto/create-report.dto';
import { UpdateReportStatusDto } from './dto/update-report.dto';

@Controller('reports')
@UseGuards(JwtGuard)
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Post()
  create(@Body() dto: CreateReportDto, @Request() req) {
    return this.reportsService.create(req.user.id, dto);
  }

  @Get('mine')
  listMine(@Request() req) {
    return this.reportsService.listMine(req.user.id);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  @Get()
  listAll(@Query('status') status?: ReportStatus) {
    return this.reportsService.listAll(status);
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  @Patch(':id/status')
  updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateReportStatusDto,
    @Request() req,
  ) {
    return this.reportsService.updateStatus(id, dto.status, req.user.id);
  }
}
