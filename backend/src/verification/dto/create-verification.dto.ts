import {
  IsString,
  IsOptional,
} from 'class-validator';

export class CreateVerificationDto {

  @IsOptional()
  @IsString()
  nidaNumber?: string;

  @IsOptional()
  @IsString()
  drivingLicense?: string;

  @IsOptional()
  @IsString()
  nidaDocument?: string;

  @IsOptional()
  @IsString()
  licenseDocument?: string;

  @IsOptional()
  @IsString()
  profilePhoto?: string;

  @IsOptional()
  @IsString()
  selfieVerification?: string;
}
