import { execFileSync } from 'node:child_process';
import './env';

/**
 * Once per run: apply every migration to the test database as core_owner, and make sure
 * the Firebase Auth Emulator is up (`npm run emulator:auth`).
 */
export default async function globalSetup(): Promise<void> {
  execFileSync('node', ['scripts/migrate.mjs'], { stdio: 'pipe', env: process.env });
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  try {
    await fetch(`http://${host}/`);
  } catch {
    throw new Error(
      `The Firebase Auth Emulator is not reachable at ${host}. Start it with: npm run emulator:auth`,
    );
  }
}
