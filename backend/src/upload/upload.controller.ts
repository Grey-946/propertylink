import {
  Controller,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  ParseFilePipe,
  MaxFileSizeValidator,
  FileTypeValidator,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';

import { JwtGuard } from '../auth/guards/jwt.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import {
  CloudinaryService,
  UploadedImageFile,
} from '../cloudinary/cloudinary.service';

const MAX_FILE_SIZE = 100 * 1024 * 1024;

@Controller('upload')
export class UploadController {
  constructor(private readonly cloudinaryService: CloudinaryService) {}

  @UseGuards(JwtGuard, RolesGuard)
  @Roles('ADMIN', 'AGENT')
  @Post()
  @UseInterceptors(FileInterceptor('file'))
  async uploadFile(
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new MaxFileSizeValidator({ maxSize: MAX_FILE_SIZE }),
          new FileTypeValidator({
            fileType: /(jpg|jpeg|png|webp|mp4|webm|mov|avi|mkv)/i,
          }),
        ],
      }),
    )
    file: UploadedImageFile,
  ) {
    return this.cloudinaryService.uploadFile(file);
  }
}
