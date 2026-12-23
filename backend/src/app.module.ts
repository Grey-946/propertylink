import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import * as Joi from 'joi';
import { AppController } from './app.controller';
import { AppService } from './app.service';

import { AuthModule } from './auth/auth.module';
import { PrismaModule } from './prisma/prisma.module';
import { PropertiesModule } from './properties/properties.module';
import { AdminModule } from './admin/admin.module';
import { VerificationModule } from './verification/verification.module';
import { UploadModule } from './upload/upload.module';
import { FavoritesModule } from './favorites/favorites.module';
import { ReviewsModule } from './reviews/reviews.module';
import { ChatModule } from './chat/chat.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AuditModule } from './audit/audit.module';
import { PaymentsModule } from './payments/payments.module';
import { ReportsModule } from './reports/reports.module';
import { AmenitiesModule } from './amenities/amenities.module';
import { SavedSearchesModule } from './saved-searches/saved-searches.module';
import { LeadsModule } from './leads/leads.module';
import { FeaturedModule } from './featured/featured.module';
import { SessionsModule } from './sessions/sessions.module';
import { PublicAgentsModule } from './agents/public-agents.module';
import { NidaModule } from './nida/nida.module';
import { InquiriesModule } from './inquiries/inquiries.module';
import { EmailModule } from './email/email.module';
import { SmsModule } from './sms/sms.module';
import { PhoneVerificationModule } from './phone-verification/phone-verification.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: Joi.object({
        NODE_ENV: Joi.string()
          .valid('development', 'test', 'production')
          .default('development'),

        PORT: Joi.number().port().default(3000),

        DATABASE_URL: Joi.string().required(),

        JWT_SECRET: Joi.string().min(32).required(),

        FRONTEND_URL: Joi.string().uri().optional(),
        APP_URL: Joi.string().uri().optional(),

        COOKIE_SECURE: Joi.boolean().default(false),

        // Trusted identity-check (NIDA/license) expiry window in days.
        IDENTITY_CHECK_EXPIRY_DAYS: Joi.number().integer().min(1).default(365),
      }).or('FRONTEND_URL', 'APP_URL').unknown(true),
    }),

    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 60,
      },
    ]),

    PrismaModule,
    AuthModule,
    PropertiesModule,
    AdminModule,
    VerificationModule,
    UploadModule,
    FavoritesModule,
    ReviewsModule,
    ChatModule,
    NotificationsModule,
    AuditModule,
    PaymentsModule,
    ReportsModule,
    AmenitiesModule,
    SavedSearchesModule,
    LeadsModule,
    FeaturedModule,
    SessionsModule,
    PublicAgentsModule,
    NidaModule,
    InquiriesModule,
    EmailModule,
    SmsModule,
    PhoneVerificationModule,
    ScheduleModule.forRoot(),
  ],
  controllers: [AppController],
  providers: [AppService, { provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
