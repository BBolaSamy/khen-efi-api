import { Module, Type } from '@nestjs/common';
import { ExampleModule } from './modules/example';
import { FeaturesModule } from './modules/features';
import { LibraryModule } from './modules/library';
import { IdentityModule } from './modules/identity';
import { InsightsModule } from './modules/insights';
import { IntegrationModule } from './modules/integration';
import { NotebookModule } from './modules/notebook';
import { NotificationsModule } from './modules/notifications';
import { ProgramsModule } from './modules/programs';
import { SupervisionModule } from './modules/supervision';
import { PlatformModule } from './platform/platform.module';

/**
 * The eight modules of the design (section 5) on platform. The `example` module is the
 * template to copy (S-002, design section 20): it is loaded outside production only.
 */
const TEMPLATE: Type[] = process.env.ENVIRONMENT === 'production' ? [] : [ExampleModule];

@Module({
  imports: [
    PlatformModule,
    IdentityModule,
    ProgramsModule,
    NotebookModule,
    NotificationsModule,
    SupervisionModule,
    FeaturesModule,
    LibraryModule,
    IntegrationModule,
    InsightsModule,
    ...TEMPLATE,
  ],
})
export class AppModule {}
