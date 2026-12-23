import { IsBoolean } from 'class-validator';

export class SetSavedSearchActiveDto {
  @IsBoolean()
  active: boolean;
}
