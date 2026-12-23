import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

import { IdentityCheckStatus } from '@prisma/client';

export class UpdateCheckIdentityDto {
  @IsEnum(IdentityCheckStatus)
  status: IdentityCheckStatus;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}