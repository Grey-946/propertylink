import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateCheckStatusDto {
  @IsIn([
    'NOT_SUBMITTED',
    'PENDING',
    'UNDER_REVIEW',
    'APPROVED',
    'REJECTED',
    'REQUEST_CHANGES',
    'RESUBMISSION_REQUIRED',
  ])
  status:
    | 'NOT_SUBMITTED'
    | 'PENDING'
    | 'UNDER_REVIEW'
    | 'APPROVED'
    | 'REJECTED'
    | 'REQUEST_CHANGES'
    | 'RESUBMISSION_REQUIRED';

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}