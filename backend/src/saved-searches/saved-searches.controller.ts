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
import { SavedSearchesService } from './saved-searches.service';
import { CreateSavedSearchDto } from './dto/create-saved-search.dto';
import { SetSavedSearchActiveDto } from './dto/set-active.dto';

@Controller('saved-searches')
@UseGuards(JwtGuard)
export class SavedSearchesController {
  constructor(private readonly savedSearchesService: SavedSearchesService) {}

  @Post()
  create(@Body() dto: CreateSavedSearchDto, @Request() req) {
    return this.savedSearchesService.create(req.user.id, dto);
  }

  @Get('mine')
  listMine(@Request() req) {
    return this.savedSearchesService.listMine(req.user.id);
  }

  @Patch(':id/active')
  setActive(
    @Param('id') id: string,
    @Body() dto: SetSavedSearchActiveDto,
    @Request() req,
  ) {
    return this.savedSearchesService.setActive(id, req.user.id, dto.active);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Request() req) {
    return this.savedSearchesService.remove(id, req.user.id);
  }
}
