import { IsString, Matches } from 'class-validator';

export class CheckPhoneVerificationDto {
  @IsString()
  @Matches(/^\d{4,10}$/, {
    message: 'Invalid verification code format',
  })
  code!: string;
}