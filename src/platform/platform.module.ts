import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { ConfigModule } from './config/config.module';
import { RequestContextMiddleware } from './context/request-context.middleware';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';
import { JobsModule } from './jobs/jobs.module';
import { OutboxModule } from './outbox/outbox.module';
import { RateLimitModule } from './rate-limit/rate-limit.module';
import { SettingsModule } from './settings/settings.module';

/** Cross-cutting infrastructure. Depends on no module under src/modules. */
@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    AuthModule,
    RateLimitModule,
    OutboxModule,
    JobsModule,
    HealthModule,
    SettingsModule,
  ],
})
export class PlatformModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('*');
  }
}
