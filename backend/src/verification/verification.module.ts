import { Module } from '@nestjs/common';
import { VerificationController } from './verification.controller';
import { VerificationService } from './verification.service';
import { AdminVerificationController } from './admin-verification.controller';
import { AdminVerificationService } from './admin-verification.service';
import { TrustService } from './trust.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { AuditModule } from '../audit/audit.module';
import { NidaModule } from '../nida/nida.module';

@Module({
  imports: [NotificationsModule, AuditModule, NidaModule],
  controllers: [
    VerificationController,
    AdminVerificationController,
  ],
  providers: [
    VerificationService,
    AdminVerificationService,
    TrustService,
  ],
  exports: [
    VerificationService,
    TrustService,
  ],
})
export class VerificationModule {}