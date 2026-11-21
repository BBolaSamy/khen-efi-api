import { Module } from '@nestjs/common';
import { ExampleModule } from './modules/example';
import { IdentityModule } from './modules/identity';
import { NotebookModule } from './modules/notebook';
import { ProgramsModule } from './modules/programs';
import { PlatformModule } from './platform/platform.module';

@Module({
  imports: [PlatformModule, IdentityModule, ProgramsModule, NotebookModule, ExampleModule],
})
export class AppModule {}
