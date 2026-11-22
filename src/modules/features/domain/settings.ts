/**
 * A church's general settings (design section 10): each key is typed here, with its default
 * and its check. A key with no row has its default. The CHURCH_SETTINGS port mirrors these
 * keys; the service that implements it makes the compiler compare the two.
 */
interface SettingDefinition<T> {
  default: T;
  check: (v: unknown) => v is T;
  rule: string;
}

export const SETTINGS = {
  /**
   * The lowest study year whose child may have his own account ("self"); below it a child is
   * linked only through a guardian. Default 6: sixth primary.
   */
  min_independent_study_year: {
    default: 6,
    check: (v: unknown): v is number =>
      Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 18,
    rule: 'an integer from 1 to 18',
  } satisfies SettingDefinition<number>,
};

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = (typeof SETTINGS)[K]['default'];

export function isSettingKey(key: string): key is SettingKey {
  return key in SETTINGS;
}
