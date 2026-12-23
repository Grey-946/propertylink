import { ArrayNotEmpty, IsArray, IsOptional, IsString, MaxLength } from 'class-validator';

import { Permission } from '../../auth/permissions';

export class SetUserPermissionsDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  permissions: Permission[];
}
