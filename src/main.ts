import 'reflect-metadata';
import { createApp } from './bootstrap';
import { APP_CONFIG, AppConfig } from './platform/config/config';
import { loadEnvFile } from './platform/config/load-env-file';

async function main(): Promise<void> {
  loadEnvFile();
  const app = await createApp();
  const config = app.get<AppConfig>(APP_CONFIG);
  await app.listen(config.port);
}

main().catch((error: unknown) => {
  console.error('core-api failed to start', error);
  process.exit(1);
});
