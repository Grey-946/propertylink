import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PropertiesController } from './properties.controller';
import { PropertiesService } from './properties.service';
import { CloudinaryModule } from '../cloudinary/cloudinary.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AuditModule } from '../audit/audit.module';
import { PaymentsModule } from '../payments/payments.module';
import { SavedSearchesModule } from '../saved-searches/saved-searches.module';
import { VerificationModule } from '../verification/verification.module';

@Module({
  imports: [
    CloudinaryModule,
    NotificationsModule,
    AuditModule,
    PaymentsModule,
    SavedSearchesModule,
    VerificationModule,
    JwtModule.register({ secret: process.env.JWT_SECRET }),
  ],
  controllers: [PropertiesController],
  providers: [PropertiesService],
  exports: [PropertiesService],
})
export class PropertiesModule {}
