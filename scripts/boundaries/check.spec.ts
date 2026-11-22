import { readFileSync } from 'node:fs';
import { BoundaryConfig, checkBoundaries, findCycle } from './check';

const config: BoundaryConfig = {
  modules: { identity: [], programs: ['identity'], notebook: ['identity', 'programs'] },
};

function rules(files: Record<string, string>, cfg = config): string[] {
  return checkBoundaries(files, cfg).map((v) => v.rule);
}

describe('checkBoundaries', () => {
  it('accepts an import of an allowed module through its index', () => {
    expect(
      rules({
        'src/modules/programs/application/programs.service.ts': `import { IdentityService } from '../../identity';`,
        'src/modules/notebook/api/x.controller.ts': `import { x } from '../../programs/index';`,
      }),
    ).toEqual([]);
  });

  it('fails on a deep import into another module', () => {
    expect(
      rules({
        'src/modules/programs/application/s.ts': `import { Repo } from '../../identity/infra/repo';`,
      }),
    ).toEqual(['index-only']);
  });

  it('fails on a module that is not in the allowed list', () => {
    expect(
      rules({ 'src/modules/identity/application/s.ts': `import { P } from '../../programs';` }),
    ).toEqual(['allowed-dependency']);
  });

  it('fails when platform imports any module', () => {
    expect(
      rules({ 'src/platform/outbox/worker.ts': `export { X } from '../../modules/identity';` }),
    ).toEqual(['platform-independent']);
  });

  it('fails when domain imports NestJS, Prisma or infra', () => {
    expect(
      rules({
        'src/modules/notebook/domain/a.ts': `import { Injectable } from '@nestjs/common';`,
        'src/modules/notebook/domain/b.ts': `import { PrismaClient } from '@prisma/client';`,
        'src/modules/notebook/domain/c.ts': `import { Repo } from '../infra/repo';`,
      }),
    ).toEqual(['pure-domain', 'pure-domain', 'pure-domain']);
  });

  it('allows domain to import platform/time (Cairo days, pure) and nothing else of platform', () => {
    expect(
      rules({
        'src/modules/notebook/domain/a.ts': `import { Day } from '../../../platform/time/day';`,
        'src/modules/notebook/domain/b.ts': `import { Outbox } from '../../../platform/outbox/outbox';`,
      }),
    ).toEqual(['pure-domain']);
  });

  it('keeps platform/time pure: no framework, no database, no other platform code', () => {
    expect(
      rules({
        'src/platform/time/day.ts': `import { x } from './other';`,
        'src/platform/time/bad.ts': `import { Injectable } from '@nestjs/common'; import { L } from '../logging/logger';`,
      }),
    ).toEqual(['pure-time', 'pure-time']);
  });

  it('allows only modules/, platform/ and the bootstrap files directly under src (design section 4)', () => {
    expect(
      rules({
        'src/main.ts': ``,
        'src/app.module.ts': ``,
        'src/shared/day.ts': ``,
        'src/utils.ts': ``,
      }),
    ).toEqual(['src-layout', 'src-layout']);
  });

  it('allows domain to import other domain files and plain packages', () => {
    expect(
      rules({
        'src/modules/notebook/domain/a.ts': `import { b } from './b'; import { ulid } from 'ulid';`,
      }),
    ).toEqual([]);
  });

  it('fails when a controller imports its own repository', () => {
    expect(
      rules({ 'src/modules/notebook/api/c.ts': `import { Repo } from '../infra/repo';` }),
    ).toEqual(['api-no-infra']);
  });

  it('fails when a controller imports SystemWork', () => {
    expect(
      rules({
        'src/modules/notebook/api/c.ts': `import { SystemWork } from '../../../platform/database/system-work';`,
        'src/modules/notebook/application/s.ts': `import { SystemWork } from '../../../platform/database/system-work';`,
      }),
    ).toEqual(['no-system-work-in-api']);
  });

  it('checks dynamic imports and re-exports too', () => {
    expect(
      rules({
        'src/modules/identity/application/s.ts': `const m = await import('../../programs/infra/r');`,
      }),
    ).toEqual(['index-only', 'allowed-dependency']);
  });

  it('fails on a module folder that is not in the config', () => {
    expect(rules({ 'src/modules/billing/index.ts': `export {};` })).toEqual(['known-module']);
  });

  it('applies the index-only rule to files outside modules', () => {
    expect(rules({ 'src/app.module.ts': `import { X } from './modules/identity/api/c';` })).toEqual(
      ['index-only'],
    );
  });
});

describe('findCycle', () => {
  it('finds a cycle in the allowed list', () => {
    expect(findCycle({ modules: { a: ['b'], b: ['c'], c: ['a'] } })).toEqual(['a', 'b', 'c', 'a']);
  });

  it('returns null for the real configuration', () => {
    const real = JSON.parse(readFileSync('boundaries.config.json', 'utf8')) as BoundaryConfig;
    expect(findCycle(real)).toBeNull();
  });
});
