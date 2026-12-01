import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import express, { type Express } from 'express';
import { SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { APP_CONFIG, AppConfig } from './platform/config/config';
import { corsOptions } from './platform/cors/cors';
import { ErrorFilter } from './platform/errors/error.filter';
import { createValidationPipe } from './platform/errors/validation';
import { logger } from './platform/logging/logger';
import { NestJsonLogger } from './platform/logging/nest-logger';
import { initSentry } from './platform/logging/sentry';
import { buildOpenApiDocument } from './platform/openapi/openapi';

/** Global settings every instance of the app gets: main, tests and the OpenAPI script. */
export function configureApp(app: INestApplication): void {
  const config = app.get<AppConfig>(APP_CONFIG);
  initSentry(config.sentryDsn, config.environment, config.version);
  app.useLogger(new NestJsonLogger(logger));
  // Caddy sits in front on the private Docker network: trust its X-Forwarded-For only.
  (app.getHttpAdapter().getInstance() as Express).set('trust proxy', 'loopback, uniquelocal');
  // The profile photo is sent as the image itself (S-087), at most 300 KB; JSON stays at 100 KB.
  app.use(
    '/v1/profiles/:profileId/photo',
    express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '300kb' }),
  );
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new ErrorFilter());
  // Browser apps call only from the origins in CORS_ORIGINS; without it, no CORS headers (S-093).
  if (config.corsOrigins.length > 0) app.enableCors(corsOptions(config.corsOrigins));
  app.enableShutdownHooks();
  if (config.environment !== 'production') {
    SwaggerModule.setup('docs', app, () => buildOpenApiDocument(app));
  }
}

/** Builds the application without listening. */
export async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  configureApp(app);
  return app;
}
