import 'dotenv/config';
import { NestFactory } from '@nestjs/core';

import {
  ValidationPipe,
} from '@nestjs/common';

import helmet from 'helmet';

import cookieParser from 'cookie-parser';

import { AppModule } from './app.module';
import { CsrfMiddleware } from './common/middleware/csrf.middleware';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
  rawBody: true,
});

  // Security headers
  app.use(helmet());

  // Prevent caching of sensitive API responses
  app.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  // Parse HTTP cookies
  app.use(cookieParser());

  // CSRF double-submit protection
  app.use((req, res, next) => {
    const middleware = new CsrfMiddleware();
    middleware.use(req, res, next);
  });

  // Request validation
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // Restrict browser origins
  app.enableCors({
    origin: process.env.FRONTEND_URL ?? process.env.APP_URL,
    credentials: true,
  });

  const port = Number(process.env.PORT ?? 3000);

  await app.listen(port);

  console.log(`PropertyLink API running on port ${port}`);
}

bootstrap();
