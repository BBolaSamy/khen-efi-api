// Recounts each day's items reached (points, S-086) and recalculates every profile's progress from day_log, church by church, in system mode,
// 200 profiles per transaction (paged by enrollment: no full scan of day_log, S-077).
//   npm run progress:rebuild
import 'reflect-metadata';
import '../src/preload-env';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { NotebookService } from '../src/modules/notebook';
import { ProgramsService } from '../src/modules/programs';
import { SystemWork } from '../src/platform/database/system-work';

async function main(): Promise<void> {
  process.env.OUTBOX_WORKER = 'off';
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  const system = app.get(SystemWork);
  const notebook = app.get(NotebookService);
  const programs = app.get(ProgramsService);
  let profiles = 0;
  let days = 0;
  for (const tenantId of await system.tenantIds()) {
    let after: string | null = null;
    for (;;) {
      const batch: string[] = await system.forTenant(tenantId, async () => {
        const ids = await programs.enrolledProfileIds(after, 200);
        for (const profileId of ids) {
          days += await notebook.rebuildPoints(profileId);
          await notebook.rebuildProgress(tenantId, profileId);
        }
        return ids;
      });
      profiles += batch.length;
      if (batch.length < 200) break;
      after = batch[batch.length - 1]!;
    }
  }
  await app.close();
  console.log(`progress:rebuild: ${profiles} profile(s) recalculated, ${days} day(s) recounted`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
