// Module import rules (CLAUDE.md, rule 1). Fails the build on any violation.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BoundaryConfig, checkBoundaries } from './boundaries/check';

function walk(dir: string, out: Record<string, string>): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith('.ts')) out[full.split('\\').join('/')] = readFileSync(full, 'utf8');
  }
}

const config = JSON.parse(readFileSync('boundaries.config.json', 'utf8')) as BoundaryConfig;
const files: Record<string, string> = {};
walk('src', files);
const violations = checkBoundaries(files, config);

for (const v of violations) {
  console.error(`${v.file}: [${v.rule}] ${v.message}${v.specifier ? ` (${v.specifier})` : ''}`);
}
if (violations.length > 0) {
  console.error(`check:boundaries: ${violations.length} violation(s)`);
  process.exit(1);
}
console.log(`check:boundaries: ${Object.keys(files).length} files, no violations`);
