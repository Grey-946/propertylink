import {
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from "class-validator";

export class CreateInquiryDto {
  @IsUUID()
  propertyId!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  message!: string;
}