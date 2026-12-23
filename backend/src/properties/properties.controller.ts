import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Patch,
  Delete,
  Query,
  Req,
  Request,
  UseGuards,
} from '@nestjs/common';

import { JwtGuard } from '../auth/guards/jwt.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';

import { PropertiesService, PropertySort } from './properties.service';

import { CreatePropertyDto } from './dto/create-property.dto';
import { SearchPropertyDto } from './dto/search-property.dto';
import { AddPropertyImageDto } from './dto/add-property-image.dto';
import { UpdatePropertyDto } from './dto/update-property.dto';
import { MarkSoldDto } from './dto/mark-sold.dto';
import { PropertyType, ListingType, PropertyStatus, Role } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';

@Controller('properties')
export class PropertiesController {
  constructor(
    private readonly propertyService: PropertiesService,
    private readonly jwtService: JwtService,
  ) {}

  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.AGENT, Role.ADMIN)
  @Post()
  create(
    @Body() dto: CreatePropertyDto,
    @Req() req: { user: { sub: string } },
  ) {
    return this.propertyService.create(dto, req.user.sub);
  }

  @Get()
  async findAll(
    @Request() req,
    @Query('region') region?: string,
    @Query('district') district?: string,
    @Query('ward') ward?: string,
    @Query('propertyType') propertyType?: PropertyType,
    @Query('listingType') listingType?: ListingType,
    @Query('search') search?: string,
    @Query('minPrice') minPrice?: string,
    @Query('maxPrice') maxPrice?: string,
    @Query('bedrooms') bedrooms?: string,
    @Query('bathrooms') bathrooms?: string,
    @Query('sort') sort?: PropertySort,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: PropertyStatus,
  ) {
    return this.propertyService.findAll({
      region,
      district,
      ward,
      propertyType,
      listingType,
      search,
      minPrice: minPrice !== undefined ? Number(minPrice) : undefined,
      maxPrice: maxPrice !== undefined ? Number(maxPrice) : undefined,
      bedrooms: bedrooms !== undefined ? Number(bedrooms) : undefined,
      bathrooms: bathrooms !== undefined ? Number(bathrooms) : undefined,
      sort,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      status: await this.adminStatus(req, status),
    });
  }

  @Get('search')
  async search(@Query() query: SearchPropertyDto, @Request() req) {
    return this.propertyService.search(
      query,
      await this.adminStatus(req, query.status),
    );
  }

  @UseGuards(JwtGuard)
  @Get('my-properties')
  myProperties(@Request() req) {
    return this.propertyService.myProperties(req.user.id);
  }

  @UseGuards(JwtGuard)
  @Get('mine')
  findMine(@Request() req) {
    return this.propertyService.findByOwner(req.user.id);
  }

  @UseGuards(JwtGuard)
  @Get('recommendations')
  recommendations(@Request() req, @Query('limit') limit?: string) {
    return this.propertyService.getRecommendations(
      req.user.id,
      limit ? Number(limit) : undefined,
    );
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @Request() req) {
    return this.propertyService.findPublicOne(
      id,
      await this.viewer(req),
    );
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles('ADMIN')
  @Patch(':id/approve')
  approve(@Param('id') id: string, @Request() req) {
    return this.propertyService.approve(id, req.user.id);
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles('ADMIN')
  @Patch(':id/reject')
  reject(@Param('id') id: string, @Request() req) {
    return this.propertyService.reject(id, req.user.id);
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles('ADMIN', 'AGENT')
  @Patch(':id/sold')
  markSold(
    @Param('id') id: string,
    @Request() req,
    @Body() dto: MarkSoldDto,
  ) {
    return this.propertyService.markSold(id, req.user.id, req.user.role, dto.soldPrice);
  }

  private async viewer(
    req,
  ): Promise<{ id: string; role: string } | null> {
    const header = req.headers?.authorization as string | undefined;
    if (!header?.startsWith('Bearer ')) {
      return null;
    }
    try {
      const payload = await this.jwtService.verifyAsync(header.slice(7));
      if (payload?.type !== 'access' || !payload?.sub) {
        return null;
      }
      return { id: payload.sub, role: payload.role };
    } catch {
      return null;
    }
  }

  private async adminStatus(
    req,
    requested?: PropertyStatus,
  ): Promise<PropertyStatus | undefined> {
    if (!requested) {
      return undefined;
    }
    const viewer = await this.viewer(req);
    return viewer?.role === 'ADMIN' ? requested : undefined;
  }

  @UseGuards(JwtGuard)
  @Patch(':id/submit-for-review')
  submitForReview(@Param('id') id: string, @Request() req) {
    return this.propertyService.submitForReview(id, req.user.id, req.user.role);
  }

  @UseGuards(JwtGuard)
  @Patch(':id/archive')
  archive(@Param('id') id: string, @Request() req) {
    return this.propertyService.archive(id, req.user.id, req.user.role);
  }

  @UseGuards(JwtGuard)
  @Patch(':id')
  update(@Request() req, @Param('id') id: string, @Body() dto: UpdatePropertyDto) {
    return this.propertyService.update(id, dto, req.user.id, req.user.role as Role);
  }

  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.AGENT, Role.ADMIN)
  @Delete(':id')
  remove(
    @Param('id') id: string,
    @Req() req: {
      user: {
        sub: string;
        role: Role;
      };
    },
  ) {
    return this.propertyService.remove(
      id,
      req.user.sub,
      req.user.role,
    );
  }

  @UseGuards(JwtGuard)
  @Post(':id/images')
  addImage(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: AddPropertyImageDto,
  ) {
    return this.propertyService.addImage(
      id,
      req.user.id,
      req.user.role,
      dto.imageUrl,
    );
  }

  @UseGuards(JwtGuard)
  @Delete(':id/images/:imageId')
  removeImage(
    @Request() req,
    @Param('id') id: string,
    @Param('imageId') imageId: string,
  ) {
    return this.propertyService.removeImage(
      id,
      imageId,
      req.user.id,
      req.user.role,
    );
  }
}
