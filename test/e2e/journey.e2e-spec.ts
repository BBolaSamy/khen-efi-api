import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { NotebookService } from '../../src/modules/notebook';
import { SystemWork } from '../../src/platform/database/system-work';
import { addDays, cairoToday, dayToDate } from '../../src/shared/day';
import { asSystem, ownerClient, resetDatabase } from '../int/db';
import {
  CHURCH_ADMIN_PROJECT,
  clearEmulator,
  emulatorIdToken,
  emulatorUser,
  MAKHDOUM_PROJECT,
} from '../int/firebase-tokens';
import { E2eClient, writeExamples } from './client';

/**
 * The whole M1 journey of the apps, in order, against the running service:
 * sign in -> profiles -> program -> a day -> marks -> streak, plus every refusal on the way.
 * Each call is recorded as a named example for the Postman collection.
 */
describe('M1 end to end', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let api: E2eClient;
  const today = cairoToday();
  const emulatorUrl = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;

  // State carried from one step to the next, as the app would keep it.
  let firebaseIdToken: string;
  let refreshToken: string;
  let mina: { id: string; programId: string };
  let mariam: { id: string };
  let programEtag: string;

  beforeAll(async () => {
    owner = ownerClient();
    await resetDatabase(owner);
    await Promise.all([clearEmulator(MAKHDOUM_PROJECT), clearEmulator(CHURCH_ADMIN_PROJECT)]);
    app = await createApp();
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;
    api = new E2eClient(`http://127.0.0.1:${port}`, emulatorUrl);
  });

  afterAll(async () => {
    // `npm run postman:record` keeps the examples for the Postman collection.
    if (process.env.RECORD_EXAMPLES === '1') writeExamples('docs/api/examples.json');
    await app?.close();
    await owner?.$disconnect();
  });

  const churchAdminToken = () => emulatorIdToken(CHURCH_ADMIN_PROJECT, 'uid-servant-e2e');

  describe('1. health', () => {
    it('answers without a token', async () => {
      const res = await api.call('health', { example: 'Service up' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: 'ok', database: 'up' });
      expect(res.headers.get('x-request-id')).toMatch(/^req_/);
    });
  });

  describe('2. sign-in and session', () => {
    it('signs in on Firebase (the Auth Emulator) like the app does', async () => {
      const res = await api.call('emulatorSignIn', {
        example: 'Anonymous user on the emulator',
        body: { returnSecureToken: true },
      });
      expect(res.status).toBe(200);
      firebaseIdToken = res.body.idToken;
    });

    it('exchanges the Firebase token for a Core session', async () => {
      const res = await api.call('exchange', {
        example: 'Makhdoum app: signed in (account created on first sign-in)',
        body: { id_token: firebaseIdToken, client_app: 'makhdoum-app' },
      });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ token_type: 'Bearer', expires_in: 900 });
      api.bearer = res.body.access_token;
      refreshToken = res.body.refresh_token;
    });

    it("refuses a token from another app's Firebase project", async () => {
      await emulatorUser(CHURCH_ADMIN_PROJECT, 'uid-servant-e2e');
      const res = await api.call('exchange', {
        example: '401 token from another Firebase project',
        body: { id_token: churchAdminToken(), client_app: 'makhdoum-app' },
      });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthenticated');
    });

    it('refuses a Church Admin user that was not synced yet', async () => {
      const res = await api.call('exchange', {
        example: '403 Church Admin user not synced yet',
        body: { id_token: churchAdminToken(), client_app: 'church-admin' },
      });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('user_not_provisioned');
    });

    it('signs a synced Church Admin user in', async () => {
      // Church Admin's sync (milestone 4) provisions servants; here it is done by hand.
      await owner.account.create({
        data: {
          identities: {
            create: { provider: `firebase:${CHURCH_ADMIN_PROJECT}`, subject: 'uid-servant-e2e' },
          },
        },
      });
      const res = await api.call('exchange', {
        example: 'Church Admin: synced servant signed in',
        body: { id_token: churchAdminToken(), client_app: 'church-admin' },
      });
      expect(res.status).toBe(200);
    });

    it('refuses an unknown client app', async () => {
      const res = await api.call('exchange', {
        example: '422 unknown client_app',
        body: { id_token: firebaseIdToken, client_app: 'unknown-app' },
      });
      expect(res.status).toBe(422);
      expect(res.body.error.details.fields[0].field).toBe('client_app');
    });
  });

  describe('3. profiles', () => {
    it('has no profiles before any is linked', async () => {
      const res = await api.call('listProfiles', { example: 'No profiles yet' });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ items: [], next_cursor: null });
    });

    it('refuses a call without a token', async () => {
      const res = await api.call('listProfiles', { example: '401 no token', bearer: null });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('unauthenticated');
    });

    it('creates two test children (development route), enrolled in their stage', async () => {
      const minaOp = randomUUID();
      const first = await api.call('createDevProfile', {
        example: 'Created',
        body: {
          op_id: minaOp,
          display_name: 'مينا عادل',
          stage: 'primary',
          role: 'guardian',
          birth_date: '2015-03-14',
          gender: 'male',
        },
      });
      expect(first.status).toBe(201);
      expect(first.body).toMatchObject({ id: minaOp, stage: 'primary', features: ['notebook'] });
      mina = { id: first.body.id, programId: first.body.program_id };

      const again = await api.call('createDevProfile', {
        example: 'Same op_id again: same profile, nothing new',
        body: {
          op_id: minaOp,
          display_name: 'مينا عادل',
          stage: 'primary',
          role: 'guardian',
          birth_date: '2015-03-14',
          gender: 'male',
        },
      });
      expect(again.body).toEqual(first.body);

      const second = await api.call('createDevProfile', {
        example: 'Created (a second child in another stage)',
        body: { op_id: randomUUID(), display_name: 'مريم عادل', stage: 'prep', role: 'guardian' },
      });
      expect(second.status).toBe(201);
      mariam = { id: second.body.id };

      const invalid = await api.call('createDevProfile', {
        example: '422 validation_failed names each wrong field',
        body: { op_id: 'not-a-uuid', display_name: 'م', stage: 'kindergarten', role: 'guardian' },
      });
      expect(invalid.status).toBe(422);
    });

    it('lists both children with stage, program and features', async () => {
      const res = await api.call('listProfiles', { example: 'Two children' });
      expect(res.body.items).toHaveLength(2);
      const stages = res.body.items.map((p: { stage: string }) => p.stage).sort();
      expect(stages).toEqual(['prep', 'primary']);
    });
  });

  describe('4. program', () => {
    it("loads the child's program with an ETag", async () => {
      const res = await api.call('getProgram', {
        example: 'Program of the primary stage',
        params: { program_id: mina.programId },
      });
      expect(res.status).toBe(200);
      expect(res.body.stage).toBe('primary');
      expect(res.body.items.length).toBeGreaterThan(0);
      programEtag = res.headers.get('etag')!;
      expect(programEtag).toMatch(/^"pv-/);
    });

    it('answers 304 when the cached version is current', async () => {
      const res = await api.call('getProgram', {
        example: '304 cached copy still current (If-None-Match)',
        params: { program_id: mina.programId },
        headers: { 'If-None-Match': programEtag },
      });
      expect(res.status).toBe(304);
    });

    it('answers 404 for an unknown program', async () => {
      const res = await api.call('getProgram', {
        example: '404 unknown program',
        params: { program_id: randomUUID() },
      });
      expect(res.status).toBe(404);
    });
  });

  describe('5. a day in the notebook', () => {
    const day = (example: string, profile = mina.id, d = today) =>
      api.call('readDay', { example, params: { profile_id: profile, today: d } });
    const mark = (example: string, body: object, d = today, profile = mina.id) =>
      api.call('mark', { example, params: { profile_id: profile, today: d }, body });

    it('opens today with every item at 0', async () => {
      const res = await day('Empty day');
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ day: today, editable: true, complete: false });
      expect(res.body.items.every((i: { value: number }) => i.value === 0)).toBe(true);
      expect(res.body.progress).toMatchObject({ streak: 0, level: 1, part: 1, days_needed: 120 });
    });

    it('marks items and completes the day once every core item is done', async () => {
      const first = await mark('Marked: streak starts at 1', {
        op_id: randomUUID(),
        item: 'prayer_prime',
        value: 1,
      });
      expect(first.status).toBe(200);
      expect(first.body.progress.streak).toBe(1);

      await mark('Marked', { op_id: randomUUID(), item: 'prayer_compline', value: 1 });
      const done = await mark('Marked: the day is complete', {
        op_id: randomUUID(),
        item: 'bible',
        value: 2,
      });
      expect(done.body.complete).toBe(true);
      expect(done.body.progress.complete_days).toBe(1);

      const read = await day('Day after marks');
      expect(read.body).toEqual(done.body);
    });

    it('applies a retried op_id once and returns the first answer', async () => {
      const opId = randomUUID();
      const first = await mark('Marked', { op_id: opId, item: 'metanoia', value: 5 });
      const retry = await mark('Same op_id again (offline retry): first answer, no change', {
        op_id: opId,
        item: 'metanoia',
        value: 5,
      });
      expect(retry.status).toBe(200);
      expect(retry.body).toEqual(first.body);
    });

    it('caps a value above the target', async () => {
      const res = await mark('Value above the target is capped', {
        op_id: randomUUID(),
        item: 'jesus_prayer',
        value: 500,
      });
      const item = res.body.items.find((i: { key: string }) => i.key === 'jesus_prayer');
      expect(item).toMatchObject({ value: 50, target: 50 });
    });

    it('refuses an item outside the rule, a negative value, a past day and a future day', async () => {
      const outside = await mark('422 item not in that day', {
        op_id: randomUUID(),
        item: 'psalm',
        value: 1,
      });
      expect(outside.status).toBe(422);
      const negative = await mark('422 negative value', {
        op_id: randomUUID(),
        item: 'bible',
        value: -1,
      });
      expect(negative.status).toBe(422);
      const past = await mark(
        '409 day not editable (past the late-mark window)',
        { op_id: randomUUID(), item: 'bible', value: 1 },
        addDays(today, -2),
      );
      expect(past.status).toBe(409);
      const future = await day('422 future day', mina.id, addDays(today, 1));
      expect(future.status).toBe(422);
    });

    it("keeps each profile's day separate", async () => {
      const res = await day("Another child's day: untouched", mariam.id);
      expect(res.status).toBe(200);
      expect(res.body.items.every((i: { value: number }) => i.value === 0)).toBe(true);
    });

    it("refuses another account's profile", async () => {
      const stranger = randomUUID();
      const otherAccount = await owner.account.create({ data: {} });
      await asSystem(owner, DEV_TENANT_ID, async (tx) => {
        await tx.profile.create({
          data: { id: stranger, tenantId: DEV_TENANT_ID, displayName: 'بولا سمير' },
        });
        await tx.accountProfile.create({
          data: {
            accountId: otherAccount.id,
            profileId: stranger,
            tenantId: DEV_TENANT_ID,
            role: 'self',
          },
        });
      });
      const res = await day("403 another account's profile", stranger);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('forbidden');
    });

    it('delivers the day.marked events after the commit (outbox worker)', async () => {
      const deadline = Date.now() + 10_000;
      let pending = -1;
      while (Date.now() < deadline) {
        pending = await owner.outbox.count({
          where: { type: 'day.marked', status: { not: 'done' } },
        });
        if (pending === 0) break;
        await new Promise((r) => setTimeout(r, 200));
      }
      expect(pending).toBe(0);
      await expect(owner.outbox.count({ where: { type: 'day.marked' } })).resolves.toBeGreaterThan(
        0,
      );
    });
  });

  describe('6. streak milestone', () => {
    it('reports a milestone on the fifth day in a row', async () => {
      // Four earlier days, as if marked on those days, then progress rebuilt from them.
      const child = await api.call('createDevProfile', {
        example: 'Created',
        body: {
          op_id: randomUUID(),
          display_name: 'كيرلس نبيل',
          stage: 'primary',
          role: 'guardian',
        },
      });
      const { programVersionId } = await asSystem(owner, DEV_TENANT_ID, (tx) =>
        tx.enrollment.findFirstOrThrow({ where: { profileId: child.body.id } }),
      );
      await asSystem(owner, DEV_TENANT_ID, (tx) =>
        tx.dayLog.createMany({
          data: [4, 3, 2, 1].map((n) => ({
            tenantId: DEV_TENANT_ID,
            profileId: child.body.id,
            day: dayToDate(addDays(today, -n)),
            programVersionId,
            marks: { bible: 1 },
          })),
        }),
      );
      await app
        .get(SystemWork)
        .forTenant(DEV_TENANT_ID, () =>
          app.get(NotebookService).rebuildProgress(DEV_TENANT_ID, child.body.id),
        );

      const res = await api.call('mark', {
        example: 'Marked: a streak milestone is reached (celebrate)',
        params: { profile_id: child.body.id, today },
        body: { op_id: randomUUID(), item: 'bible', value: 1 },
      });
      expect(res.body.progress).toMatchObject({ streak: 5, streak_milestone: 5 });
    });
  });

  describe('7. refresh and revocation', () => {
    it('rotates the refresh token, and a reused one revokes the session', async () => {
      const res = await api.call('refresh', {
        example: 'New pair (store both tokens)',
        body: { refresh_token: refreshToken },
      });
      expect(res.status).toBe(200);
      const old = refreshToken;
      refreshToken = res.body.refresh_token;
      api.bearer = res.body.access_token;

      const reuse = await api.call('refresh', {
        example: '401 old refresh token reused: the session is revoked',
        body: { refresh_token: old },
      });
      expect(reuse.status).toBe(401);

      const after = await api.call('refresh', {
        example: '401 session revoked: sign in again',
        body: { refresh_token: refreshToken },
      });
      expect(after.status).toBe(401);
    });
  });
});
