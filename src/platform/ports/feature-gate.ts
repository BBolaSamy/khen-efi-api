/**
 * Port: which features a profile has (design section 10). Implemented by the features module;
 * identity (the picker), notifications (nothing is sent for a feature that is off), supervision
 * and library (a feature that is off is not shown to the servants either) resolve it at
 * runtime, so no module imports features.
 */
export interface FeatureGate {
  /** With an app version, only the features that version can show. */
  effective(
    refs: { profileId: string; tenantId: string }[],
    appVersion?: string | null,
  ): Promise<Map<string, string[]>>;
  isOn(ref: { profileId: string; tenantId: string }, key: string): Promise<boolean>;
  /**
   * For a Church Admin screen of the feature: on for some place in these services (null:
   * anywhere in the church). A feature that is off is not shown to the servants (section 10).
   */
  isOnForServices(tenantId: string, key: string, serviceIds: string[] | null): Promise<boolean>;
}

export const FEATURE_GATE = Symbol('FEATURE_GATE');
