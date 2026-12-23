import {
  IsString,
  IsNumber,
  IsOptional,
  IsEnum,
  IsInt,
  IsArray,
  Min,
  Max,
  ArrayMaxSize,
} from 'class-validator';

import {
  PropertyType,
  ListingType,
  PropertyStatus,
} from '@prisma/client';

export class CreatePropertyDto {
  @IsString()
  title: string;

  @IsString()
  description: string;

  @IsNumber()
  price: number;

  @IsEnum(PropertyType)
  propertyType: PropertyType;

  @IsEnum(ListingType)
  listingType: ListingType;

  @IsString()
  region: string;

  @IsString()
  district: string;

  @IsString()
  ward: string;

  @IsOptional()
  @IsInt()
  bedrooms?: number;

  @IsOptional()
  @IsInt()
  bathrooms?: number;

  @IsOptional()
  @IsNumber()
  size?: number;

  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  amenities?: string[];

  @IsOptional()
  @IsEnum(PropertyStatus)
  status?: 'DRAFT' | 'PENDING';
}
