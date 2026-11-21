import { Module } from '@nestjs/common';
import { ProgramsModule } from '../programs';
import { SupervisionModule } from '../supervision';
import { FeaturesService } from './application/features.service';
import { FeatureRepository } from './infra/feature.repository';

@Module({
  imports: [ProgramsModule, SupervisionModule],
  providers: [FeaturesService, FeatureRepository],
  exports: [FeaturesService],
})
export class FeaturesModule {}
