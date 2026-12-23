import { IsUrl } from 'class-validator';

export class AddPropertyImageDto {
  @IsUrl()
  imageUrl: string;
}
