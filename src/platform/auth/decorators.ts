import { SetMetadata } from '@nestjs/common';

export const PUBLIC_ROUTE = 'core:public';
export const REQUIRED_SCOPES = 'core:scopes';

/** A route anyone may call without a Core access token (sign-in, refresh, health). */
export const Public = () => SetMetadata(PUBLIC_ROUTE, true);

/** Only client apps holding every listed scope may call this route. */
export const RequireScopes = (...scopes: string[]) => SetMetadata(REQUIRED_SCOPES, scopes);
