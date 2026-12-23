import { IsNumber, IsOptional, Min } from 'class-validator';

export class MarkSoldDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  soldPrice?: number;
}
