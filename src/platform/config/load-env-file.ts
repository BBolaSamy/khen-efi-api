import { existsSync } from 'node:fs';

/** Local convenience: read `.env` when present. Servers pass real environment variables. */
export function loadEnvFile(path = '.env'): void {
  if (existsSync(path)) process.loadEnvFile(path);
}
