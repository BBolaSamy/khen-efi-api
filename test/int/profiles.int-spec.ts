import { Controller, Get, INestApplication, Module, Param } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { Db } from '../../src/platform/database/db';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

/** A profile-scoped probe: what the request is allowed to see. */
@Controller('v1/profiles/:profileId/probe')
class ProbeController {
  constructor(private readonly db: Db) {}
  @Get() async probe(@Param('profileId') profileId: string) {
    const [settings] = await this.db.client.$queryRaw<{ profile: string }[]>`
      SELECT current_setting('app.profile_id') AS profile`;
    return { profileId, active: settings?.profile };
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

describe('S-012 profiles and the active profile', () => {
  let app: INestApplication;
  let owner: PrismaClient;

  beforeAll(async () => {
    owner = ownerClient();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, ProbeModule],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  });

  beforeEach(() => resetDatabase(owner));

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  /** A church, a mother with two children, and another family's child. */
  async function family() {
    const tenantId = (await owner.tenant.create({ data: { name: 'كنيسة' } })).id;
    const mother = await signedInAccount(app, owner);
    const other = await signedInAccount(app, owner);
    const [child1, child2, stranger] = [randomUUID(), randomUUID(), randomUUID()];
    await asSystem(owner, tenantId, async (tx) => {
      for (const [id, name] of [
        [child1, 'مينا عادل'],
        [child2, 'مريم عادل'],
        [stranger, 'بولا سمير'],
      ] as const) {
        await tx.profile.create({ data: { id, tenantId, displayName: name } });
      }
      await tx.accountProfile.createMany({
        data: [
          { accountId: mother.accountId, profileId: child1, tenantId, role: 'guardian' },
          { accountId: mother.accountId, profileId: child2, tenantId, role: 'guardian' },
          { accountId: other.accountId, profileId: stranger, tenantId, role: 'self' },
        ],
      });
    });
    return { tenantId, mother, other, child1, child2, stranger };
  }

  it("GET /v1/profiles returns the account's profiles only, with role and features", async () => {
    const f = await family();
    const res = await http(app)
      .get('/v1/profiles')
      .set('Authorization', f.mother.bearer)
      .expect(200);
    expect(res.body.next_cursor).toBeNull();
    // Both links share a creation time, so the order falls back to the name.
    expect(res.body.items).toEqual([
      {
        id: f.child2,
        display_name: 'مريم عادل',
        stage: null,
        role: 'guardian',
        program_id: null,
        features: ['leaderboard', 'library', 'notebook'],
        pin_protected: false,
      },
      {
        id: f.child1,
        display_name: 'مينا عادل',
        stage: null,
        role: 'guardian',
        program_id: null,
        features: ['leaderboard', 'library', 'notebook'],
        pin_protected: false,
      },
    ]);
  });

  it('opens a linked profile and runs the request as that profile', async () => {
    const f = await family();
    const res = await http(app)
      .get(`/v1/profiles/${f.child2}/probe`)
      .set('Authorization', f.mother.bearer)
      .expect(200);
    expect(res.body).toEqual({ profileId: f.child2, active: f.child2 });
  });

  it("answers 403 forbidden for another account's profile", async () => {
    const f = await family();
    const res = await http(app)
      .get(`/v1/profiles/${f.stranger}/probe`)
      .set('Authorization', f.mother.bearer)
      .expect(403);
    expect(res.body.error.code).toBe('forbidden');
  });

  it('answers 404 for a profile id that is not a UUID, and 401 without a session', async () => {
    const f = await family();
    await http(app).get('/v1/profiles/abc/probe').set('Authorization', f.mother.bearer).expect(404);
    await http(app).get(`/v1/profiles/${f.child1}/probe`).expect(401);
    await http(app).get('/v1/profiles').expect(401);
  });

  describe('POST /v1/dev/profiles (outside production)', () => {
    const body = (opId: string) => ({
      op_id: opId,
      display_name: 'يوحنا جرجس',
      stage: 'prep',
      role: 'self',
      birth_date: '2012-04-01',
      gender: 'male',
    });

    it('creates a test profile linked to the caller, once per op_id', async () => {
      const me = await signedInAccount(app, owner);
      const opId = randomUUID();
      const first = await http(app)
        .post('/v1/dev/profiles')
        .set('Authorization', me.bearer)
        .send(body(opId))
        .expect(201);
      expect(first.body).toMatchObject({ id: opId, display_name: 'يوحنا جرجس', role: 'self' });

      const again = await http(app)
        .post('/v1/dev/profiles')
        .set('Authorization', me.bearer)
        .send(body(opId))
        .expect(201);
      expect(again.body).toEqual(first.body);
      // core_owner is under forced RLS too: count in system mode for the dev church.
      await expect(asSystem(owner, DEV_TENANT_ID, (tx) => tx.accountProfile.count())).resolves.toBe(
        1,
      );

      const list = await http(app).get('/v1/profiles').set('Authorization', me.bearer).expect(200);
      expect(list.body.items.map((p: { id: string }) => p.id)).toEqual([opId]);
    });

    it("refuses an op_id that is another account's profile", async () => {
      const a = await signedInAccount(app, owner);
      const b = await signedInAccount(app, owner);
      const opId = randomUUID();
      await http(app)
        .post('/v1/dev/profiles')
        .set('Authorization', a.bearer)
        .send(body(opId))
        .expect(201);
      const res = await http(app)
        .post('/v1/dev/profiles')
        .set('Authorization', b.bearer)
        .send(body(opId))
        .expect(409);
      expect(res.body.error.code).toBe('conflict');
    });

    it('validates the stage and the op_id', async () => {
      const me = await signedInAccount(app, owner);
      const res = await http(app)
        .post('/v1/dev/profiles')
        .set('Authorization', me.bearer)
        .send({ ...body('not-a-uuid'), stage: 'kindergarten' })
        .expect(422);
      const fields = res.body.error.details.fields.map((f: { field: string }) => f.field).sort();
      expect(fields).toEqual(['op_id', 'stage']);
    });
  });
});

describe('S-012 the development route in production', () => {
  it('does not exist when ENVIRONMENT=production', async () => {
    const saved = { ...process.env };
    process.env.ENVIRONMENT = 'production';
    // Empty, not deleted: @prisma/client reloads missing variables from .env when imported.
    process.env.FIREBASE_AUTH_EMULATOR_HOST = '';
    let app: INestApplication | undefined;
    try {
      // Load the modules afresh so the controller list is decided as on a production server.
      let bootstrap: typeof import('../../src/bootstrap') | undefined;
      await jest.isolateModulesAsync(async () => {
        bootstrap = await import('../../src/bootstrap');
      });
      app = await bootstrap!.createApp();
      await app.init();
      const res = await http(app).post('/v1/dev/profiles').send({}).expect(404);
      expect(res.body.error.code).toBe('not_found');
    } finally {
      await app?.close();
      process.env = saved;
    }
  });
});
