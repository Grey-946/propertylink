import { IsOptional, IsUUID } from 'class-validator';

export class CreateConversationDto {
  @IsUUID()
  agentId: string;

  @IsOptional()
  @IsUUID()
  propertyId?: string;
}
