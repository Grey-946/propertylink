import { Module } from '@nestjs/common';
import { MailerModule } from '@nestjs-modules/mailer';

import { MailService } from './mail.service';

function mailConfigured() {
  return Boolean(
    process.env.MAIL_HOST &&
      process.env.MAIL_USER &&
      process.env.MAIL_PASSWORD,
  );
}

@Module({
  imports: [
    MailerModule.forRoot({
      transport: mailConfigured()
        ? {
            host: process.env.MAIL_HOST,
            port: Number(process.env.MAIL_PORT ?? 587),
            secure: false,
            auth: {
              user: process.env.MAIL_USER,
              pass: process.env.MAIL_PASSWORD,
            },
          }
        : { jsonTransport: true },
      defaults: {
        from:
          process.env.MAIL_FROM ??
          'PropertyLink <no-reply@propertylink.local>',
      },
    }),
  ],
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
