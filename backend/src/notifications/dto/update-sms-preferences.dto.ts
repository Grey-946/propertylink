import { IsBoolean } from 'class-validator';

export class UpdateSmsPreferencesDto {
  @IsBoolean()
  smsNotificationsEnabled!: boolean;
}