import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { CHURCH_SETTINGS } from '../../platform/ports/church-settings';
import { FEATURE_GATE } from '../../platform/ports/feature-gate';
import { AdminFeaturesController } from './api/admin-features.controller';
import { AdminSettingsController } from './api/admin-settings.controller';
import { FeatureGuard } from './api/feature.guard';
import { AdminFeaturesService } from './application/admin-features.service';
import { ProgramsModule } from '../programs';
import { SupervisionModule } from '../supervision';
import { FeaturesService } from './application/features.service';
import { ChurchSettingsService } from './application/church-settings.service';
import { ChurchSettingRepository } from './infra/church-setting.repository';
import { FeatureRepository } from './infra/feature.repository';

@Module({
  imports: [ProgramsModule, SupervisionModule],
  controllers: [AdminFeaturesController, AdminSettingsController],
  providers: [
    FeaturesService,
    AdminFeaturesService,
    FeatureRepository,
    ChurchSettingsService,
    ChurchSettingRepository,
    { provide: FEATURE_GATE, useExisting: FeaturesService },
    { provide: CHURCH_SETTINGS, useExisting: ChurchSettingsService },
    { provide: APP_GUARD, useClass: FeatureGuard },
  ],
  exports: [FeaturesService, FEATURE_GATE, CHURCH_SETTINGS],
})
export class FeaturesModule {}
