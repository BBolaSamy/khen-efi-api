import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity';
import { LinkRequestsController } from './api/link-requests.controller';
import { LinkRequestsService } from './application/link-requests.service';
import { SupervisionService } from './application/supervision.service';
import { SupervisionRepository } from './infra/supervision.repository';

@Module({
  imports: [IdentityModule],
  controllers: [LinkRequestsController],
  providers: [SupervisionService, LinkRequestsService, SupervisionRepository],
  exports: [SupervisionService],
})
export class SupervisionModule {}
