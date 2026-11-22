import * as path from 'node:path';
import * as ts from 'typescript';

export interface BoundaryConfig {
  modules: Record<string, string[]>;
}

export interface Violation {
  file: string;
  specifier: string;
  rule: string;
  message: string;
}

/** Packages a file under domain/ may never import: framework, ORM, I/O. */
const DOMAIN_FORBIDDEN_PACKAGES = [/^@nestjs\//, /^@prisma\//, /^\.prisma\//, /^prisma$/];

/** Pure date helpers (a day in Africa/Cairo): the only platform code domain/ may import. */
const PURE_TIME = 'src/platform/time';

/** Files allowed directly under src/: the service's entry and root module. */
const SRC_ROOT_FILES = ['main.ts', 'bootstrap.ts', 'app.module.ts', 'preload-env.ts'];

interface Location {
  kind: 'module' | 'platform' | 'other';
  module?: string;
  layer?: string;
}

function locate(file: string): Location {
  const parts = file.split('/');
  if (parts[0] !== 'src') return { kind: 'other' };
  if (parts[1] === 'platform') return { kind: 'platform' };
  if (parts[1] === 'modules' && parts[2]) {
    return { kind: 'module', module: parts[2], layer: parts.length > 4 ? parts[3] : undefined };
  }
  return { kind: 'other' };
}

/** `src/modules/x/index.ts` or the folder itself, with or without extension. */
function isModuleIndex(target: string, module: string): boolean {
  const base = `src/modules/${module}`;
  return target === base || target === `${base}/index` || target === `${base}/index.ts`;
}

function resolveRelative(fromFile: string, specifier: string): string {
  return path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier));
}

/** Detects a cycle in the allowed-dependency graph. Returns the cycle path or null. */
export function findCycle(config: BoundaryConfig): string[] | null {
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const visit = (node: string): string[] | null => {
    if (state.get(node) === 'done') return null;
    if (state.get(node) === 'visiting') return [...stack.slice(stack.indexOf(node)), node];
    state.set(node, 'visiting');
    stack.push(node);
    for (const next of config.modules[node] ?? []) {
      const cycle = visit(next);
      if (cycle) return cycle;
    }
    stack.pop();
    state.set(node, 'done');
    return null;
  };
  for (const node of Object.keys(config.modules)) {
    const cycle = visit(node);
    if (cycle) return cycle;
  }
  return null;
}

/**
 * Checks every import of every file against the module rules.
 * `files` maps a repository-relative path (src/...) to its source text.
 */
export function checkBoundaries(
  files: Record<string, string>,
  config: BoundaryConfig,
): Violation[] {
  const violations: Violation[] = [];
  const cycle = findCycle(config);
  if (cycle) {
    violations.push({
      file: 'boundaries.config.json',
      specifier: '',
      rule: 'no-cycles',
      message: `dependency cycle: ${cycle.join(' -> ')}`,
    });
  }

  for (const [file, text] of Object.entries(files)) {
    const from = locate(file);
    const [root, top = ''] = file.split('/');
    const depth = file.split('/').length;
    if (
      root === 'src' &&
      !['modules', 'platform'].includes(top) &&
      !(depth === 2 && SRC_ROOT_FILES.includes(top))
    ) {
      violations.push({
        file,
        specifier: '',
        rule: 'src-layout',
        message: 'src/ holds modules/, platform/ and the bootstrap files only (design section 4)',
      });
    }
    if (from.kind === 'module' && from.module && !(from.module in config.modules)) {
      violations.push({
        file,
        specifier: '',
        rule: 'known-module',
        message: `module "${from.module}" is not listed in boundaries.config.json`,
      });
    }

    for (const ref of ts.preProcessFile(text, true, true).importedFiles) {
      const specifier = ref.fileName;
      const relative = specifier.startsWith('.');
      const target = relative ? resolveRelative(file, specifier) : undefined;
      const to = target ? locate(target) : undefined;
      const report = (rule: string, message: string) =>
        violations.push({ file, specifier, rule, message });

      if (from.kind === 'module' && from.layer === 'domain') {
        if (!relative && DOMAIN_FORBIDDEN_PACKAGES.some((re) => re.test(specifier))) {
          report('pure-domain', 'domain/ may not import NestJS or Prisma');
        }
        const pureTime = target?.startsWith(`${PURE_TIME}/`) ?? false;
        if (to && (to.layer === 'infra' || (to.kind === 'platform' && !pureTime))) {
          report('pure-domain', 'domain/ may not import infra/ or platform (except platform/time)');
        }
      }

      // platform/time is the one part of platform domain code may use, so it stays pure.
      if (file.startsWith(`${PURE_TIME}/`)) {
        const inside = target?.startsWith(`${PURE_TIME}/`) ?? false;
        if ((relative && !inside) || DOMAIN_FORBIDDEN_PACKAGES.some((re) => re.test(specifier))) {
          report('pure-time', 'platform/time may import only its own files and plain packages');
        }
      }

      if (from.kind === 'module' && from.layer === 'api' && to && to.module === from.module) {
        if (to.layer === 'infra') report('api-no-infra', 'a controller never calls a repository');
      }

      if (
        from.kind === 'module' &&
        from.layer === 'api' &&
        target?.startsWith('src/platform/database/system-work')
      ) {
        report('no-system-work-in-api', 'SystemWork is not reachable from a controller');
      }

      if (!to || to.kind !== 'module' || !to.module || !target) continue;

      if (from.kind === 'platform') {
        report('platform-independent', 'platform may not import any module');
        continue;
      }
      if (to.module === from.module) continue;

      if (!isModuleIndex(target, to.module)) {
        report('index-only', `import module "${to.module}" through its index.ts only`);
      }
      if (from.kind === 'module' && from.module) {
        const allowed = config.modules[from.module] ?? [];
        if (!allowed.includes(to.module)) {
          report('allowed-dependency', `"${from.module}" may not depend on "${to.module}"`);
        }
      }
    }
  }
  return violations;
}
