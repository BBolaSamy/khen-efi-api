/**
 * Port: a church's general settings (design section 10, "It also holds general settings").
 * The features module owns them (table `church_setting`) and provides this port; identity,
 * which may not import features, reads through it at runtime.
 */
export interface ChurchSettingValues {
  /** The lowest study year whose child may have his own account ("self"). */
  min_independent_study_year: number;
}

export interface ChurchSettingsReader {
  /** The church's value, or the key's default when it has none. */
  get<K extends keyof ChurchSettingValues>(
    tenantId: string,
    key: K,
  ): Promise<ChurchSettingValues[K]>;
}

export const CHURCH_SETTINGS = Symbol('CHURCH_SETTINGS');
