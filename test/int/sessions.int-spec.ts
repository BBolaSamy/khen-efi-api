import { Controller, Get, INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/bootstrap';
import {
  SessionService,
  SessionTokens,
} from '../../src/modules/identity/application/session.service';
import { AccessTokens } from '../../src/platform/auth/access-token';
import { RequireScopes } from '../../src/platform/auth/decorators';
import { UnitOfWork } from '../../src/platform/database/unit-of-work';
import { http } from './http';
import { ownerClient, resetDatabase } from './db';

@Controller('probe-auth')
class ProbeController {
  @Get('me') me(): { ok: true } {
    return { ok: true };
  }
  @RequireScopes('supervision') @Get('supervision') supervision(): { ok: true } {
    return { ok: true };
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

describe('S-010 client apps and Core sessions', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let accountId: string;

  beforeAll(async () => {
    owner = ownerClient();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, ProbeModule],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    accountId = (await owner.account.create({ data: {} })).id;
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const startSession = (clientApp = 'makhdoum-app'): Promise<SessionTokens> =>
    app.get(UnitOfWork).run({}, () => app.get(SessionService).issue(accountId, clientApp));

  it('knows the client apps with their Firebase project and scopes', async () => {
    const rows = await owner.clientApp.findMany({ orderBy: { key: 'asc' } });
    expect(rows.map((r) => [r.key, r.scopes])).toEqual([
      ['church-admin', ['profiles', 'notebook', 'supervision']],
      ['core-admin', ['admin']], // the dashboard (S-072)
      ['makhdoum-app', ['profiles', 'notebook', 'devices']],
    ]);
  });

  it('issues a 15-minute access token for the account, app and scopes, and stores only a hash', async () => {
    const tokens = await startSession();
    expect(tokens.expiresIn).toBe(900);
    const claims = await app.get(AccessTokens).verify(tokens.accessToken);
    expect(claims).toMatchObject({
      accountId,
      clientApp: 'makhdoum-app',
      scopes: ['profiles', 'notebook', 'devices'],
    });
    const stored = await owner.refreshToken.findMany();
    expect(stored).toHaveLength(1);
    expect(stored[0]?.tokenHash).not.toContain(tokens.refreshToken);
  });

  it('refreshes into a new pair and rotates the refresh token', async () => {
    const first = await startSession();
    const res = await http(app)
      .post('/v1/auth/refresh')
      .send({ refresh_token: first.refreshToken })
      .expect(200);
    expect(res.body).toMatchObject({ token_type: 'Bearer', expires_in: 900 });
    expect(res.body.refresh_token).not.toBe(first.refreshToken);

    // The new refresh token works once more.
    await http(app)
      .post('/v1/auth/refresh')
      .send({ refresh_token: res.body.refresh_token })
      .expect(200);
  });

  it('revokes the whole session when an old refresh token is reused', async () => {
    const first = await startSession();
    const second = await http(app)
      .post('/v1/auth/refresh')
      .send({ refresh_token: first.refreshToken })
      .expect(200);

    const reuse = await http(app)
      .post('/v1/auth/refresh')
      .send({ refresh_token: first.refreshToken })
      .expect(401);
    expect(reuse.body.error.code).toBe('unauthenticated');

    // The legitimate newer token is dead too: the session is revoked.
    await http(app)
      .post('/v1/auth/refresh')
      .send({ refresh_token: second.body.refresh_token })
      .expect(401);
    const session = await owner.session.findFirstOrThrow();
    expect(session.revokedReason).toBe('refresh_token_reused');
  });

  it('refuses an unknown refresh token', async () => {
    await http(app)
      .post('/v1/auth/refresh')
      .send({ refresh_token: 'x'.repeat(43) })
      .expect(401);
  });

  it('guards every route: no token 401, valid token 200, expired token 401 token_expired', async () => {
    await http(app).get('/probe-auth/me').expect(401);
    const tokens = await startSession();
    await http(app)
      .get('/probe-auth/me')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(200);

    const expired = await app
      .get(AccessTokens)
      .sign(
        { accountId, clientApp: 'makhdoum-app', scopes: ['notebook'], sessionId: 's' },
        new Date(Date.now() - 16 * 60_000),
      );
    const res = await http(app)
      .get('/probe-auth/me')
      .set('Authorization', `Bearer ${expired}`)
      .expect(401);
    expect(res.body.error.code).toBe('token_expired');
  });

  it('restricts a scoped route to client apps that hold the scope', async () => {
    const makhdoum = await startSession('makhdoum-app');
    await http(app)
      .get('/probe-auth/supervision')
      .set('Authorization', `Bearer ${makhdoum.accessToken}`)
      .expect(403);
    const churchAdmin = await startSession('church-admin');
    await http(app)
      .get('/probe-auth/supervision')
      .set('Authorization', `Bearer ${churchAdmin.accessToken}`)
      .expect(200);
  });

  it('keeps public routes open', async () => {
    await http(app).get('/health').expect(200);
  });
});
