/**
 * Loads a Church Admin export into a running Core through the integration endpoints.
 *
 *   CORE_URL=http://localhost:3000 INTEGRATION_API_KEY=... \
 *     npx ts-node --transpile-only scripts/church-admin-import.ts export.json
 *
 * Safe to run again: every call is a PUT with the record's updated_at.
 */
import { readFileSync } from 'node:fs';
import { ChurchAdminExport, importExport } from './church-admin-import-lib';

async function main() {
  const file = process.argv[2];
  const base = process.env.CORE_URL;
  const key = process.env.INTEGRATION_API_KEY;
  if (!file || !base || !key) {
    console.error(
      'usage: CORE_URL=... INTEGRATION_API_KEY=... church-admin-import.ts <export.json>',
    );
    process.exit(2);
  }
  const data = JSON.parse(readFileSync(file, 'utf8')) as ChurchAdminExport;
  const report = await importExport(data, async (path, body) => {
    const res = await fetch(`${base}/v1/integration/${path}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Integration-Key': key },
      body: JSON.stringify(body),
    });
    return res.status;
  });
  console.log(`sent ${report.sent}, failed ${report.failed.length}`);
  for (const f of report.failed) console.log(`  ${f.status} ${f.path}`);
  const counts = await fetch(`${base}/v1/integration/counts`, {
    headers: { 'X-Integration-Key': key },
  });
  console.log('core counts:', await counts.text());
  process.exit(report.failed.length ? 1 : 0);
}

void main();
