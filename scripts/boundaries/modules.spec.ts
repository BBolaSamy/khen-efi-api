import 'reflect-metadata';
import { existsSync, readdirSync } from 'node:fs';
import * as path from 'node:path';
import { MODULE_METADATA } from '@nestjs/common/constants';

/*
 * The shape the design gives every module (sections 4 and 5): one @Module that exports one
 * service, named after the module, from a fixed set of folders. Ports (platform's contracts,
 * provided by a module) may be exported next to it; no other class may.
 */
const SRC = path.join(__dirname, '../../src/modules');
const DESIGN_MODULES = [
  'identity',
  'programs',
  'notebook',
  'progress',
  'supervision',
  'notifications',
  'features',
  'library',
  'integration',
  'insights',
];
const pascal = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

describe('module shape (design section 5)', () => {
  it('has exactly the ten modules of the design, plus the template to copy', () => {
    const folders = readdirSync(SRC).filter((f) => !f.startsWith('.'));
    expect(folders.sort()).toEqual([...DESIGN_MODULES, 'example'].sort());
  });

  it.each(DESIGN_MODULES)('%s has the module files and layers', (name) => {
    for (const part of [
      `${name}.module.ts`,
      'index.ts',
      'events.ts',
      'api',
      'application',
      'domain',
      'infra',
    ]) {
      expect(existsSync(path.join(SRC, name, part))).toBe(true);
    }
  });

  it.each(DESIGN_MODULES)('%s exports one service, named after the module', async (name) => {
    const index = (await import(path.join(SRC, name, 'index.ts'))) as Record<string, unknown>;
    const module = index[`${pascal(name)}Module`];
    expect(module).toBeDefined();
    const exported = (Reflect.getMetadata(MODULE_METADATA.EXPORTS, module as object) ??
      []) as unknown[];
    const classes = exported.filter((e): e is { name: string } => typeof e === 'function');
    expect(classes.map((c) => c.name)).toEqual([`${pascal(name)}Service`]);
    // The index offers no other service either.
    const services = Object.entries(index)
      .filter(([, v]) => typeof v === 'function')
      .map(([k]) => k)
      .filter((k) => /(Service|Sender|Pushes|Close|Reminders?)$/.test(k));
    expect(services).toEqual([`${pascal(name)}Service`]);
  });
});
