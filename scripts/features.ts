/**
 * Switches features until the dashboard exists (S-072). Needs a core-admin access token of a
 * user who holds Church Admin's admin permission.
 *
 *   CORE_URL=... CORE_ADMIN_TOKEN=... npx ts-node --transpile-only scripts/features.ts list
 *   ... scripts/features.ts set church <key> on|off
 *   ... scripts/features.ts set stage <stage> <key> on|off
 *   ... scripts/features.ts set service <service-id> <key> on|off
 */
import { randomUUID } from 'node:crypto';

async function call(method: string, path: string, body?: object): Promise<unknown> {
  const res = await fetch(`${process.env.CORE_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.CORE_ADMIN_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!process.env.CORE_URL || !process.env.CORE_ADMIN_TOKEN) {
    throw new Error('set CORE_URL and CORE_ADMIN_TOKEN');
  }
  if (command === 'list') {
    const table = (await call('GET', '/v1/admin/features')) as {
      features: { key: string }[];
      rows: {
        scope: string;
        name: string;
        ref: string;
        features: Record<string, { enabled: boolean; source: string }>;
      }[];
    };
    for (const row of table.rows) {
      const cells = table.features.map((f) => {
        const c = row.features[f.key]!;
        return `${f.key}=${c.enabled ? 'on' : 'off'}(${c.source})`;
      });
      console.log(
        `${row.scope.padEnd(8)} ${row.name} ${row.ref ? `[${row.ref}]` : ''}  ${cells.join('  ')}`,
      );
    }
    return;
  }
  if (command === 'set') {
    const [scope, ...rest] = args;
    const ref = scope === 'church' ? '' : rest.shift();
    const [key, state] = rest;
    if (!scope || !key || (state !== 'on' && state !== 'off') || (scope !== 'church' && !ref)) {
      throw new Error('usage: set church|stage <stage>|service <id> <key> on|off');
    }
    const path =
      scope === 'church'
        ? `/v1/admin/church/features/${key}`
        : scope === 'stage'
          ? `/v1/admin/stages/${ref}/features/${key}`
          : `/v1/admin/cohorts/${ref}/features/${key}`;
    console.log(await call('PUT', path, { op_id: randomUUID(), enabled: state === 'on' }));
    return;
  }
  throw new Error('commands: list | set');
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exit(1);
});
