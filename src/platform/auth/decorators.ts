import { SetMetadata } from '@nestjs/common';

export const PUBLIC_ROUTE = 'core:public';
export const REQUIRED_SCOPES = 'core:scopes';

/** A route anyone may call without a Core access token (sign-in, refresh, health). */
export const Public = () => SetMetadata(PUBLIC_ROUTE, true);

/** Only client apps holding every listed scope may call this route. */
export const RequireScopes = (...scopes: string[]) => SetMetadata(REQUIRED_SCOPES, scopes);

export const ALLOW_LOCKED_PROFILE = 'core:allow-locked-profile';

/** A route that works on a profile locked by its PIN (only the unlock itself). */
export const AllowLockedProfile = () => SetMetadata(ALLOW_LOCKED_PROFILE, true);

export const INTEGRATION_ROUTE = 'core:integration';

/**
 * Church Admin's backend only: the server key in X-Integration-Key, never a user session.
 * The request runs in system mode for the church the key belongs to.
 */
export const IntegrationRoute = () => SetMetadata(INTEGRATION_ROUTE, true);

export const FEATURE_KEY = 'core:feature';

/**
 * The feature a route belongs to (design section 10). The guard in the features module
 * answers 403 feature_disabled when it is off for the route's profile.
 */
export const FeatureKey = (key: string) => SetMetadata(FEATURE_KEY, key);

export const READS_OTHERS_DATA = 'core:reads-others-data';

/**
 * The route returns another person's data to the caller (a follower): it must write
 * access_log, and docs/routes.md lists it (S-076).
 */
export const ReadsOthersData = () => SetMetadata(READS_OTHERS_DATA, true);
