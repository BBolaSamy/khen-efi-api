/** What the guard learns when an account opens one of its profiles. */
export interface ProfileGrant {
  tenantId: string;
  role: 'self' | 'guardian';
  /** The profile has a PIN and this session has not unlocked it. */
  locked: boolean;
}

/**
 * Port: may this account open this profile? Implemented by the identity module, which owns
 * account_profile. platform only declares it, so it depends on no module.
 */
export interface ProfileAccess {
  grant(accountId: string, profileId: string, sessionId: string): Promise<ProfileGrant | null>;
}

export const PROFILE_ACCESS = Symbol('PROFILE_ACCESS');

/** Route parameter that names the active profile: /v1/profiles/:profileId/... */
export const PROFILE_PARAM = 'profileId';
