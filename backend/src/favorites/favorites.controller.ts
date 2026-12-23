import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';

import { JwtGuard } from '../auth/guards/jwt.guard';
import { FavoritesService } from './favorites.service';
import { CreateFavoriteDto } from './dto/create-favorite.dto';

@Controller('favorites')
export class FavoritesController {
  constructor(private readonly favoritesService: FavoritesService) {}

  @UseGuards(JwtGuard)
  @Post()
  create(@Request() req, @Body() dto: CreateFavoriteDto) {
    return this.favoritesService.create(req.user.id, dto);
  }

  @UseGuards(JwtGuard)
  @Get()
  findMine(@Request() req) {
    return this.favoritesService.findMine(req.user.id);
  }

  @UseGuards(JwtGuard)
  @Delete(':id')
  remove(@Request() req, @Param('id') id: string) {
    return this.favoritesService.remove(id, req.user.id);
  }
}
