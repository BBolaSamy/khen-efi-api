import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { SupervisionService } from './application/supervision.service';
import { SupervisionRepository } from './infra/supervision.repository';

@Module({
  imports: [IdentityModule],
  providers: [SupervisionService, SupervisionRepository],
  exports: [SupervisionService],
})
export class SupervisionModule {}
