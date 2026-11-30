/**
 * Which features a profile has (design section 10). The most specific level wins: the
 * service beats the stage, the stage beats the church. At each level a church's own setting
 * beats the default every church starts with. A feature nobody turned on is off.
 */
export type Scope = 'church' | 'stage' | 'service';

export interface FeatureRule {
  scope: Scope;
  /** '' for the church, the stage name, or the service's id. */
  scopeRef: string;
  key: string;
  enabled: boolean;
  /** The church's own setting (true) or the default of every church (false). */
  own: boolean;
}

export interface ProfilePlace {
  stage: string | null;
  /** The service(s) the profile belongs to through its class; usually one. */
  serviceIds: readonly string[];
}

function decide(rules: FeatureRule[]): boolean | null {
  if (rules.length === 0) return null;
  const own = rules.filter((r) => r.own);
  const pool = own.length > 0 ? own : rules;
  // Two services that disagree: the feature is shown if one of them offers it.
  return pool.some((r) => r.enabled);
}

/** Where the answer came from: the level that decided, or nothing set (off). */
export type Source = Scope | 'none';

export function explain(
  key: string,
  rules: readonly FeatureRule[],
  place: ProfilePlace,
): { enabled: boolean; source: Source } {
  const mine = rules.filter((r) => r.key === key);
  const service = decide(
    mine.filter((r) => r.scope === 'service' && place.serviceIds.includes(r.scopeRef)),
  );
  if (service !== null) return { enabled: service, source: 'service' };
  const stage = decide(mine.filter((r) => r.scope === 'stage' && r.scopeRef === place.stage));
  if (stage !== null) return { enabled: stage, source: 'stage' };
  const church = decide(mine.filter((r) => r.scope === 'church'));
  return church === null
    ? { enabled: false, source: 'none' }
    : { enabled: church, source: 'church' };
}

export function featureOn(
  key: string,
  rules: readonly FeatureRule[],
  place: ProfilePlace,
): boolean {
  return explain(key, rules, place).enabled;
}

export function resolveFeatures(
  keys: readonly string[],
  rules: readonly FeatureRule[],
  place: ProfilePlace,
): string[] {
  return keys.filter((k) => featureOn(k, rules, place));
}

/**
 * A Church Admin screen of a feature (the servants' library, the servants' board): on when
 * the feature is on for some place the servant's people can be in, in one of these services
 * at any makhdoum stage. `serviceIds` null: anywhere in the church (the priest). A servant's
 * own stage is not a place his people are in.
 */
export function onForServices(
  key: string,
  rules: readonly FeatureRule[],
  stages: readonly string[],
  serviceIds: readonly string[] | null,
): boolean {
  const services = serviceIds ?? [
    ...new Set(rules.filter((r) => r.key === key && r.scope === 'service').map((r) => r.scopeRef)),
  ];
  const placesIn: (readonly string[])[] =
    serviceIds === null
      ? [[], ...services.map((s) => [s])]
      : services.length > 0
        ? services.map((s) => [s])
        : [[]];
  const atStages = [null, ...stages.filter((s) => s !== 'servant')];
  return atStages.some((stage) =>
    placesIn.some((ids) => featureOn(key, rules, { stage, serviceIds: ids })),
  );
}

/** "1.4.0" >= "1.10.0"? Compares numeric parts; a missing version is 0.0.0. */
export function versionAtLeast(have: string | null, need: string | null): boolean {
  if (need === null) return true;
  const parse = (v: string | null) => (v ?? '0.0.0').split('.').map((n) => Number(n) || 0);
  const [a, b] = [parse(have), parse(need)];
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return true;
}
