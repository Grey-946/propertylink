import { IsEnum, IsOptional } from 'class-validator';

import { VerificationStatus } from '@prisma/client';

export class ListVerificationsQueryDto {
  @IsOptional()
  @IsEnum(VerificationStatus, {
    message: 'status must be a valid verification status',
  })
  status?: VerificationStatus;
}
