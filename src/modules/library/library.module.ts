import { Module, OnModuleInit } from '@nestjs/common';
import { IdentityModule, IdentityService } from '../identity';
import { ProgramsModule } from '../programs';
import { SupervisionModule } from '../supervision';
import { LibraryAdminController, ShelfController } from './api/library.controller';
import { LibraryService } from './application/library.service';
import { LibraryRepository } from './infra/library.repository';

@Module({
  imports: [IdentityModule, ProgramsModule, SupervisionModule],
  controllers: [LibraryAdminController, ShelfController],
  providers: [LibraryService, LibraryRepository],
  exports: [LibraryService],
})
export class LibraryModule implements OnModuleInit {
  constructor(
    private readonly identity: IdentityService,
    private readonly repo: LibraryRepository,
  ) {}

  /** A profile's readings go with its data (S-075); the church's books stay. */
  onModuleInit(): void {
    this.identity.registerEraser('library', async (profileId) => ({
      library_readings: await this.repo.eraseReadings(profileId),
    }));
  }
}
