import {
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

export class ReplyInquiryDto {
  @IsString()
  @MinLength(2)
  @MaxLength(2000)
  reply!: string;
}