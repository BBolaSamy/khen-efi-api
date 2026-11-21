import './preload-env';
import 'reflect-metadata';
import { createApp } from './bootstrap';
import { APP_CONFIG, AppConfig } from './platform/config/config';
import { logger } from './platform/logging/logger';

async function main(): Promise<void> {
  const app = await createApp();
  const config = app.get<AppConfig>(APP_CONFIG);
  await app.listen(config.port);
  logger.info({ port: config.port, version: config.version }, 'core-api listening');
}

main().catch((error: unknown) => {
  logger.fatal({ err: error }, 'core-api failed to start');
  process.exit(1);
});
