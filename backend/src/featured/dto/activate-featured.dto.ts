import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class ActivateFeaturedDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  durationDays?: number;
}
