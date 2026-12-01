import './preload-env';
import 'reflect-metadata';
import { createApp } from './bootstrap';
import { SystemAdminsService } from './modules/identity/application/system-admins.service';
import { APP_CONFIG, AppConfig } from './platform/config/config';
import { logger } from './platform/logging/logger';

const USAGE = 'usage: node dist/main.js system-admin invite [--owner] <email>';

async function main(): Promise<void> {
  const app = await createApp();
  const config = app.get<AppConfig>(APP_CONFIG);
  await app.listen(config.port);
  logger.info({ port: config.port, version: config.version }, 'core-api listening');
}

/**
 * The server command for the dashboard's users (S-106): an invite link for the first owner,
 * or a new password for one who lost his. Printed to this terminal only, never to the logs.
 *   docker exec -e ADMIN_URL=https://admin.<host> core-api-1 \
 *     node dist/main.js system-admin invite --owner <email>
 */
async function systemAdminCommand(args: string[]): Promise<void> {
  const [what, ...rest] = args;
  const email = rest.find((a) => !a.startsWith('--'));
  if (what !== 'invite' || !email) {
    process.stderr.write(`${USAGE}\n`);
    process.exit(2);
  }
  process.env.OUTBOX_WORKER = 'off';
  const app = await createApp();
  await app.init();
  try {
    const invite = await app
      .get(SystemAdminsService, { strict: false })
      .createInvite(null, email, rest.includes('--owner') ? 'owner' : 'admin');
    const base = (process.env.ADMIN_URL ?? '<the dashboard address>').replace(/\/+$/, '');
    process.stdout.write(
      `Invite for ${invite.email} (${invite.role}), valid until ${invite.expiresAt.toISOString()}:\n` +
        `${base}/#/accept?token=${invite.token}\n` +
        'Open it, choose a password. It works once.\n',
    );
  } finally {
    await app.close();
  }
}

const command =
  process.argv[2] === 'system-admin' ? systemAdminCommand(process.argv.slice(3)) : main();
command.catch((error: unknown) => {
  logger.fatal({ err: error }, 'core-api failed to start');
  process.exit(1);
});
