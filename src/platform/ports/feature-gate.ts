/**
 * Port: which features a profile has (design section 10). Implemented by the features module;
 * identity (the picker) and notifications (nothing is sent for a feature that is off) resolve
 * it at runtime, so no module imports features.
 */
export interface FeatureGate {
  /** With an app version, only the features that version can show. */
  effective(
    refs: { profileId: string; tenantId: string }[],
    appVersion?: string | null,
  ): Promise<Map<string, string[]>>;
  isOn(ref: { profileId: string; tenantId: string }, key: string): Promise<boolean>;
}

export const FEATURE_GATE = Symbol('FEATURE_GATE');
