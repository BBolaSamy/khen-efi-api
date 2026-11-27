/**
 * Kinds of notification a profile can turn on or off (design section 13). Times are Cairo
 * hours; kinds sent on an event have none.
 */
export const KINDS = {
  tree_reminder: { time: '20:00' },
  level_up: { time: null },
  medal: { time: null },
  link: { time: null },
  encouragement: { time: null },
  rule_changed: { time: null },
  level_changed: { time: null },
  communion_reminder: { time: '12:00' },
  confession_reminder: { time: '12:00' },
  /** All the item reminders at once; each item's time is set apart (item-reminders.ts). */
  item_reminder: { time: null },
  /** A new book in the library (S-082). */
  library: { time: null },
  /** The servant decided an edit request (S-083). */
  edit_request: { time: null },
  /** Wednesday and Friday, the eve of each big fast, Lent's stations (S-084). */
  fast_reminder: { time: '07:00' },
} as const satisfies Record<string, { time: string | null }>;

export type Kind = keyof typeof KINDS;
export const KIND_NAMES = Object.keys(KINDS) as Kind[];

export interface Preference {
  kind: Kind;
  enabled: boolean;
  /** "HH:00" in Cairo for kinds sent at a time, null for the others. */
  time: string | null;
}

export function isKind(value: string): value is Kind {
  return value in KINDS;
}

/** Every kind, with what the profile chose or the default (on, at the default time). */
export function effectivePrefs(stored: Preference[]): Preference[] {
  const chosen = new Map(stored.map((p) => [p.kind, p]));
  return KIND_NAMES.map((kind) => {
    const pref = chosen.get(kind);
    const defaultTime = KINDS[kind].time;
    return {
      kind,
      enabled: pref?.enabled ?? true,
      time: defaultTime === null ? null : (pref?.time ?? defaultTime),
    };
  });
}

/**
 * The feature each kind belongs to: a kind whose feature is off for the profile is not sent
 * (design section 10). `link` belongs to none: it is always sent. `library` is the library's; `edit_request` is account data, always sent.
 */
export function featureOfKind(kind: string): string | null {
  if (kind === 'link' || kind === 'edit_request') return null;
  return kind === 'library' ? 'library' : 'notebook';
}
