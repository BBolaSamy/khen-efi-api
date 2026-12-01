import { INestApplication } from '@nestjs/common';
import { SystemAdminsService } from '../../src/modules/identity/application/system-admins.service';
import { http } from './http';

export const ADMIN_PASSWORD = 'invented-test-pass-1';

/**
 * A system admin of the dashboard, made the real way (S-106): an invite (from the server
 * command for an owner, from the owner otherwise), accepted with a password. Returns the
 * bearer header value of the session the acceptance opens.
 */
export async function systemAdminSession(
  app: INestApplication,
  options: { email?: string; role?: 'owner' | 'admin' } = {},
): Promise<{ bearer: string; accountId: string; email: string }> {
  const email = options.email ?? `admin-${Math.random().toString(36).slice(2, 10)}@example.test`;
  const invite = await app
    .get(SystemAdminsService)
    .createInvite(null, email, options.role ?? 'owner');
  const res = await http(app)
    .post('/v1/admin/auth/accept-invite')
    .send({ token: invite.token, password: ADMIN_PASSWORD })
    .expect(200);
  return {
    bearer: `Bearer ${res.body.access_token as string}`,
    accountId: res.body.account_id as string,
    email,
  };
}
