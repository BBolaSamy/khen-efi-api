/**
 * Push reminders for the items of the rule (design section 13, as changed on 26 November
 * 2026: every reminder is a push from the server, none is scheduled on the device). Each item
 * has the stage's default time; the profile may move it or turn it off. Times are "HH:00".
 */
export const ITEM_PREFIX = 'item:';

export interface ItemPref {
  enabled: boolean;
  /** null: the stage's default time. */
  time: string | null;
}

export interface ItemReminder {
  key: string;
  enabled: boolean;
  /** The time it goes out, or null when neither the stage nor the profile set one. */
  time: string | null;
  defaultTime: string | null;
}

export const itemKind = (key: string) => `${ITEM_PREFIX}${key}`;

/** Each item with what the profile chose, or the stage's default (on, at its time). */
export function effectiveItemReminders(
  items: { key: string; defaultTime: string | null }[],
  prefs: Map<string, ItemPref>,
): ItemReminder[] {
  return items.map(({ key, defaultTime }) => {
    const pref = prefs.get(key);
    return {
      key,
      enabled: pref?.enabled ?? true,
      time: pref?.time ?? defaultTime,
      defaultTime,
    };
  });
}

/** The open items whose reminder is on and due at this hour ("HH:00"). */
export function dueItems(
  open: { key: string; defaultTime: string | null }[],
  prefs: Map<string, ItemPref>,
  hour: string,
): string[] {
  return effectiveItemReminders(open, prefs)
    .filter((r) => r.enabled && r.time === hour)
    .map((r) => r.key);
}
