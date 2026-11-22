import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { SessionService } from '../../src/modules/identity/application/session.service';
import { UnitOfWork } from '../../src/platform/database/unit-of-work';

/** A new account with a session on the given client app. Returns the bearer header value. */
export async function signedInAccount(
  app: INestApplication,
  owner: PrismaClient,
  clientApp = 'makhdoum-app',
): Promise<{ accountId: string; bearer: string }> {
  const accountId = (await owner.account.create({ data: {} })).id;
  const tokens = await app
    .get(UnitOfWork)
    .run({}, () => app.get(SessionService).issue(accountId, clientApp));
  return { accountId, bearer: `Bearer ${tokens.accessToken}` };
}
