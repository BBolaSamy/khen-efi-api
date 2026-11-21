import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { FEATURE_GATE } from '../../platform/ports/feature-gate';
import { AdminFeaturesController } from './api/admin-features.controller';
import { AdminSettingsController } from './api/admin-settings.controller';
import { FeatureGuard } from './api/feature.guard';
import { AdminFeaturesService } from './application/admin-features.service';
import { ProgramsModule } from '../programs';
import { SupervisionModule } from '../supervision';
import { FeaturesService } from './application/features.service';
import { FeatureRepository } from './infra/feature.repository';

@Module({
  imports: [ProgramsModule, SupervisionModule],
  controllers: [AdminFeaturesController, AdminSettingsController],
  providers: [
    FeaturesService,
    AdminFeaturesService,
    FeatureRepository,
    { provide: FEATURE_GATE, useExisting: FeaturesService },
    { provide: APP_GUARD, useClass: FeatureGuard },
  ],
  exports: [FeaturesService, FEATURE_GATE],
})
export class FeaturesModule {}
