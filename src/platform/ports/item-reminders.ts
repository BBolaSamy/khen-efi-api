/**
 * Port: the items each profile has not finished today, for the push reminders (design
 * section 13). Notebook owns the rule and the marks and provides it; notifications, which
 * may not import notebook, reads through it at runtime.
 */
export interface OpenItem {
  key: string;
  /** The stage's default reminder time for the item, "HH:00" Cairo, or null for none. */
  defaultTime: string | null;
}

export interface OpenItemsSource {
  /**
   * A page of the current church's enrolled profiles (by id, after `after`), each with the
   * items of today's rule still below their target. System mode. A page shorter than
   * `limit` is the last one.
   */
  openItems(
    day: string,
    after: string | null,
    limit: number,
  ): Promise<{ profileId: string; items: OpenItem[] }[]>;
}

export const OPEN_ITEMS = Symbol('OPEN_ITEMS');
