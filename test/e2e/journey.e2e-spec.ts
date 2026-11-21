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
 * sign in -> profiles -> program -> a day -> marks -> streak -> rule, sacraments, late marks
 * -> progress and medals -> refresh, plus every refusal on the way.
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
  let medalChild: string;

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

  describe('7. rule, sacraments and late marks', () => {
    it("shows the stage's default rule for each weekday", async () => {
      const res = await api.call('readRule', {
        example: "The stage's default rule",
        params: { profile_id: mina.id },
      });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ source: 'program', effective_date: null });
      expect(res.body.weekdays).toHaveLength(7);
    });

    it('records a communion and a confession, and refuses a confession for yesterday', async () => {
      const communion = await api.call('recordSacrament', {
        example: 'Communion recorded (any day in the last 90 days)',
        params: { profile_id: mina.id },
        body: { op_id: randomUUID(), kind: 'communion', date: addDays(today, -6) },
      });
      expect(communion.status).toBe(200);
      const confession = await api.call('recordSacrament', {
        example: 'Confession recorded (today only)',
        params: { profile_id: mina.id },
        body: { op_id: randomUUID(), kind: 'confession', date: today },
      });
      expect(confession.body).toMatchObject({
        last_confession: today,
        last_communion: addDays(today, -6),
      });
      const refused = await api.call('recordSacrament', {
        example: '422 a confession is recorded on its day',
        params: { profile_id: mina.id },
        body: { op_id: randomUUID(), kind: 'confession', date: addDays(today, -1) },
      });
      expect(refused.status).toBe(422);
    });

    it('accepts a late mark on yesterday within the grace window', async () => {
      const res = await api.call('mark', {
        example: 'Late mark on yesterday (within 24 hours of its end)',
        params: { profile_id: mina.id, today: addDays(today, -1) },
        body: { op_id: randomUUID(), item: 'bible', value: 1 },
      });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ day: addDays(today, -1), editable: true });
    });
  });

  describe('8. progress and medals', () => {
    it('reads progress, equal to the day response block', async () => {
      const res = await api.call('readProgress', {
        example: 'Progress for the home screen',
        params: { profile_id: mina.id },
      });
      const day = await api.call('readDay', {
        example: 'Day after marks',
        params: { profile_id: mina.id, today },
      });
      expect(res.body).toEqual(day.body.progress);
    });

    it('earns medals a few seconds after the marks that reach them', async () => {
      // Six complete days before today, then today completed through the API.
      const child = await api.call('createDevProfile', {
        example: 'Created',
        body: {
          op_id: randomUUID(),
          display_name: 'أبانوب سمير',
          stage: 'primary',
          role: 'guardian',
        },
      });
      medalChild = child.body.id;
      const { programVersionId } = await asSystem(owner, DEV_TENANT_ID, (tx) =>
        tx.enrollment.findFirstOrThrow({ where: { profileId: child.body.id } }),
      );
      await asSystem(owner, DEV_TENANT_ID, (tx) =>
        tx.dayLog.createMany({
          data: [6, 5, 4, 3, 2, 1].map((n) => ({
            tenantId: DEV_TENANT_ID,
            profileId: child.body.id,
            day: dayToDate(addDays(today, -n)),
            programVersionId,
            marks: { prayer_prime: 1, prayer_compline: 1, bible: 2 },
            complete: true,
          })),
        }),
      );
      await app
        .get(SystemWork)
        .forTenant(DEV_TENANT_ID, () =>
          app.get(NotebookService).rebuildProgress(DEV_TENANT_ID, child.body.id),
        );
      for (const [item, value] of [
        ['prayer_prime', 1],
        ['prayer_compline', 1],
        ['bible', 2],
      ] as const) {
        await api.call('mark', {
          example: 'Marked',
          params: { profile_id: child.body.id, today },
          body: { op_id: randomUUID(), item, value },
        });
      }

      const deadline = Date.now() + 10_000;
      let earned: { key: string }[] = [];
      while (Date.now() < deadline && earned.length < 2) {
        await new Promise((r) => setTimeout(r, 250));
        const res = await api.call('listMedals', {
          example: 'Medals while the outbox catches up',
          params: { profile_id: child.body.id },
        });
        earned = res.body.earned;
      }
      const res = await api.call('listMedals', {
        example: 'Earned and locked medals',
        params: { profile_id: child.body.id },
      });
      expect(res.body.earned.map((m: { key: string }) => m.key)).toEqual(['streak_7', 'fruit_1']);
      expect(res.body.locked.length).toBeGreaterThan(0);
    });
  });

  describe('9. PIN, devices and notifications', () => {
    it('protects a profile with a PIN: another session must unlock it', async () => {
      const set = await api.call('setPin', {
        example: 'PIN set (this session stays in)',
        params: { profile_id: mariam.id },
        body: { op_id: randomUUID(), pin: '2468' },
      });
      expect(set.body).toEqual({ pin_protected: true });

      // A second sign-in on the same account: the mother's phone.
      const other = await api.call('exchange', {
        example: 'Makhdoum app: signed in (account created on first sign-in)',
        body: { id_token: firebaseIdToken, client_app: 'makhdoum-app' },
      });
      const motherPhone = other.body.access_token as string;
      const locked = await api.call('readDay', {
        example: '403 profile_locked: unlock with the PIN first',
        params: { profile_id: mariam.id, today },
        bearer: motherPhone,
      });
      expect(locked.body.error.code).toBe('profile_locked');

      const wrong = await api.call('unlock', {
        example: '403 wrong PIN (tries_before_lock)',
        params: { profile_id: mariam.id },
        body: { pin: '1111' },
        bearer: motherPhone,
      });
      expect(wrong.status).toBe(403);
      const unlocked = await api.call('unlock', {
        example: 'Unlocked for this session',
        params: { profile_id: mariam.id },
        body: { pin: '2468' },
        bearer: motherPhone,
      });
      expect(unlocked.status).toBe(200);

      const removed = await api.call('setPin', {
        example: 'PIN removed (pin: null)',
        params: { profile_id: mariam.id },
        body: { op_id: randomUUID(), pin: null },
      });
      expect(removed.body).toEqual({ pin_protected: false });
    });

    it('registers and removes a device', async () => {
      const device = await api.call('registerDevice', {
        example: 'Device registered',
        body: {
          op_id: randomUUID(),
          push_token: `fcm-token-${'e2e'.repeat(10)}`,
          platform: 'android',
        },
      });
      expect(device.status).toBe(200);
      const removed = await api.call('removeDevice', {
        example: 'Device removed (204)',
        params: { device_id: device.body.id },
      });
      expect(removed.status).toBe(204);
    });

    it('keeps the medal notification in the inbox, and marks it read', async () => {
      const deadline = Date.now() + 10_000;
      let items: { id: string; kind: string }[] = [];
      while (Date.now() < deadline && !items.some((i) => i.kind === 'medal')) {
        await new Promise((r) => setTimeout(r, 250));
        items = (
          await api.call('readInbox', {
            example: 'Inbox while the outbox catches up',
            params: { profile_id: medalChild },
          })
        ).body.items;
      }
      const inbox = await api.call('readInbox', {
        example: 'Inbox with the medals of the day (one notification)',
        params: { profile_id: medalChild },
      });
      const medal = inbox.body.items.find((i: { kind: string }) => i.kind === 'medal');
      expect(medal.body).toContain('أبانوب، ');
      const read = await api.call('markRead', {
        example: 'Marked read',
        params: { profile_id: medalChild, inbox_item_id: medal.id },
        body: { op_id: randomUUID() },
      });
      expect(read.body.read_at).not.toBeNull();
    });

    it('reads and changes notification preferences', async () => {
      const prefs = await api.call('readPrefs', {
        example: 'Defaults: every kind on',
        params: { profile_id: mina.id },
      });
      expect(prefs.body.items.length).toBeGreaterThan(0);
      const changed = await api.call('setPrefs', {
        example: 'Tree reminder at 21:00, medals off',
        params: { profile_id: mina.id },
        body: {
          op_id: randomUUID(),
          items: [
            { kind: 'tree_reminder', enabled: true, time: '21:00' },
            { kind: 'medal', enabled: false },
          ],
        },
      });
      expect(changed.body.items).toContainEqual({
        kind: 'tree_reminder',
        enabled: true,
        time: '21:00',
      });
      const refused = await api.call('setPrefs', {
        example: '422 a time off the hour',
        params: { profile_id: mina.id },
        body: {
          op_id: randomUUID(),
          items: [{ kind: 'tree_reminder', enabled: true, time: '21:30' }],
        },
      });
      expect(refused.status).toBe(422);
    });
  });

  describe('10. refresh and revocation', () => {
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
