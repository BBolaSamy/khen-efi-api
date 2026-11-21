import { Module } from '@nestjs/common';
import { ExampleModule } from './modules/example';
import { IdentityModule } from './modules/identity';
import { IntegrationModule } from './modules/integration';
import { NotebookModule } from './modules/notebook';
import { NotificationsModule } from './modules/notifications';
import { ProgramsModule } from './modules/programs';
import { SupervisionModule } from './modules/supervision';
import { PlatformModule } from './platform/platform.module';

@Module({
  imports: [
    PlatformModule,
    IdentityModule,
    ProgramsModule,
    NotebookModule,
    NotificationsModule,
    SupervisionModule,
    IntegrationModule,
    ExampleModule,
  ],
})
export class AppModule {}
