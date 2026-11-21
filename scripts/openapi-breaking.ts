// Fails when openapi.json breaks the contract compared with a base version (default: the
// staging branch). Usage: npm run openapi:breaking [-- <base.json>]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { Doc, findBreakingChanges } from './openapi/diff';

const baseArg = process.argv[2];
let baseText: string;
if (baseArg) {
  baseText = readFileSync(baseArg, 'utf8');
} else {
  const ref = process.env.OPENAPI_BASE_REF ?? 'staging';
  try {
    baseText = execFileSync('git', ['show', `${ref}:openapi.json`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const stderr = (error as { stderr?: Buffer | string }).stderr?.toString() ?? '';
    // Only a missing file on the base branch means "nothing to compare"; anything else fails.
    if (/does not exist in|exists on disk, but not in/.test(stderr)) {
      console.log(`openapi:breaking: no openapi.json on ${ref} yet, nothing to compare`);
      process.exit(0);
    }
    console.error(`openapi:breaking: cannot read ${ref}:openapi.json: ${stderr || String(error)}`);
    process.exit(1);
  }
}

const problems = findBreakingChanges(
  JSON.parse(baseText) as Doc,
  JSON.parse(readFileSync('openapi.json', 'utf8')) as Doc,
);
for (const p of problems) console.error(`breaking: ${p}`);
if (problems.length > 0) {
  console.error(`openapi:breaking: ${problems.length} breaking change(s) under /v1`);
  process.exit(1);
}
console.log('openapi:breaking: no breaking change under /v1');
