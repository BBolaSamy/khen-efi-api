import { Module } from '@nestjs/common';
import { ProgramsModule } from '../programs';
import { SupervisionModule } from '../supervision';
import { LibraryAdminController, ShelfController } from './api/library.controller';
import { LibraryService } from './application/library.service';
import { LibraryRepository } from './infra/library.repository';

@Module({
  imports: [ProgramsModule, SupervisionModule],
  controllers: [LibraryAdminController, ShelfController],
  providers: [LibraryService, LibraryRepository],
  exports: [LibraryService],
})
export class LibraryModule {}
