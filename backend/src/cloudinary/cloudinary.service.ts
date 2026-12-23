import {
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { v2 as cloudinary, UploadApiResponse } from 'cloudinary';

export interface UploadedImageFile {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

@Injectable()
export class CloudinaryService {
  constructor() {
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
      secure: true,
    });
  }

  private isConfigured() {
    return Boolean(
      process.env.CLOUDINARY_CLOUD_NAME &&
        process.env.CLOUDINARY_API_KEY &&
        process.env.CLOUDINARY_API_SECRET,
    );
  }

  private assertConfigured() {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException(
        'Image upload is not configured on the server',
      );
    }
  }

  async uploadFile(file: UploadedImageFile): Promise<UploadApiResponse> {
    this.assertConfigured();

    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: 'propertylink' },
        (error, result) => {
          if (error) return reject(error);
          resolve(result as UploadApiResponse);
        },
      );

      stream.end(file.buffer);
    });
  }

  async deleteByUrl(url: string): Promise<void> {
    try {
      if (!this.isConfigured()) return;

      const publicId = this.publicIdFromUrl(url);
      if (!publicId) return;

      await cloudinary.uploader.destroy(publicId);
    } catch {
      // Best effort: the database row is the source of truth.
    }
  }

  private publicIdFromUrl(url: string): string | null {
    const uploadIndex = url.indexOf('/upload/');
    if (uploadIndex === -1) return null;

    const path = url
      .slice(uploadIndex + '/upload/'.length)
      .replace(/^v\d+\//, '');
    const dotIndex = path.lastIndexOf('.');
    if (dotIndex === -1) return null;

    try {
      return decodeURIComponent(path.slice(0, dotIndex));
    } catch {
      return path.slice(0, dotIndex);
    }
  }
}
