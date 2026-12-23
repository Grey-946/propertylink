import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtGuard } from '../auth/guards/jwt.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { FeaturedService } from './featured.service';
import { CreateFeaturedDto } from './dto/create-featured.dto';
import { ActivateFeaturedDto } from './dto/activate-featured.dto';

@Controller('featured')
export class FeaturedController {
  constructor(private readonly featuredService: FeaturedService) {}

  @Get()
  listPublic() {
    return this.featuredService.listPublic();
  }

  @UseGuards(JwtGuard)
  @Get('mine')
  listMine(@Request() req) {
    return this.featuredService.listMine(req.user.id, req.user.role);
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles('ADMIN', 'AGENT')
  @Post()
  request(@Body() dto: CreateFeaturedDto, @Request() req) {
    return this.featuredService.request(req.user.id, req.user.role, dto);
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles('ADMIN')
  @Patch(':id/activate')
  activate(
    @Param('id') id: string,
    @Body() dto: ActivateFeaturedDto,
    @Request() req,
  ) {
    return this.featuredService.activate(
      id,
      req.user.id,
      dto.durationDays ?? 7,
    );
  }

  @UseGuards(JwtGuard)
  @Delete(':id')
  cancel(@Param('id') id: string, @Request() req) {
    return this.featuredService.cancel(id, req.user.id, req.user.role);
  }
}
