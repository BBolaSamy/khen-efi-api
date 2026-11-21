import { execFileSync } from 'node:child_process';
import './env';

/** Applies every migration to the test database once per run, as core_owner. */
export default function globalSetup(): void {
  execFileSync('node', ['scripts/migrate.mjs'], { stdio: 'pipe', env: process.env });
}
