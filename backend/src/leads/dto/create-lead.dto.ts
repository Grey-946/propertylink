import { IsUUID } from 'class-validator';

export class CreateLeadDto {
  @IsUUID()
  propertyId: string;
}
