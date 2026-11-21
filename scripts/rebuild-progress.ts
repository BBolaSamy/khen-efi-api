// Recalculates every profile's progress from day_log, church by church, in system mode.
//   npm run progress:rebuild
import 'reflect-metadata';
import '../src/preload-env';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { NotebookService } from '../src/modules/notebook';
import { SystemWork } from '../src/platform/database/system-work';

async function main(): Promise<void> {
  process.env.OUTBOX_WORKER = 'off';
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const system = app.get(SystemWork);
  const notebook = app.get(NotebookService);
  let profiles = 0;
  for (const tenantId of await system.tenantIds()) {
    await system.forTenant(tenantId, async () => {
      for (const profileId of await notebook.profilesWithDays()) {
        await notebook.rebuildProgress(tenantId, profileId);
        profiles += 1;
      }
    });
  }
  await app.close();
  console.log(`progress:rebuild: ${profiles} profile(s) recalculated`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
