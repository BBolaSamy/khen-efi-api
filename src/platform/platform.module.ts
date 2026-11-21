import { Module } from '@nestjs/common';
import { ConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';

/** Cross-cutting infrastructure. Depends on no module under src/modules. */
@Module({
  imports: [ConfigModule, DatabaseModule, HealthModule],
})
export class PlatformModule {}
