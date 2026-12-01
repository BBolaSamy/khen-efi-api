import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Every .ts file under a folder, tests left out. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [path] : [];
  });
}

describe('S-093 OpenAPI schema names', () => {
  // Swagger names a schema after its class. Two classes with one name become one schema, and
  // a route then documents the other class's fields (GET /v1/cohorts showed the integration
  // body). Every exported class name in src/ is therefore unique.
  it('gives no two exported classes the same name', () => {
    const where = new Map<string, string[]>();
    for (const file of sources(join(__dirname, '..', '..'))) {
      for (const match of readFileSync(file, 'utf8').matchAll(/^export class (\w+)/gm)) {
        where.set(match[1]!, [...(where.get(match[1]!) ?? []), file]);
      }
    }
    const duplicates = [...where].filter(([, files]) => files.length > 1);
    expect(duplicates).toEqual([]);
  });
});
