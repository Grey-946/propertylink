import { IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

export class CreateFeaturedDto {
  @IsUUID()
  propertyId: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  durationDays?: number;
}
