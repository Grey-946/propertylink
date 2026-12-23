import { Equals, IsBoolean } from 'class-validator';

export class StartPhoneVerificationDto {
  @IsBoolean()
  @Equals(true)
  consent!: boolean;
}