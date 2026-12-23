import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { Plan } from '@prisma/client';

export class CheckoutDto {
  @IsEnum(Plan)
  plan: Plan;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  provider?: string;
}
