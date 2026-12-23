import { IsEnum } from 'class-validator';
import { VerificationStatus } from '@prisma/client';

export class UpdateVerificationDto {
  @IsEnum(VerificationStatus)
  status: VerificationStatus;
}
