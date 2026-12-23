import { IsEnum } from 'class-validator';

import { VerificationDocumentType } from '@prisma/client';

export class UploadDocumentDto {
  @IsEnum(VerificationDocumentType)
  documentType: VerificationDocumentType;
}