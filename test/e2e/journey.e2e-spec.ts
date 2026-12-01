import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { NotebookService } from '../../src/modules/notebook';
import { SystemAdminsService } from '../../src/modules/identity/application/system-admins.service';
import { TrafficCounter } from '../../src/modules/insights/application/traffic-counter';
import { NightlyClose } from '../../src/modules/notebook/application/nightly-close';
import { SystemWork } from '../../src/platform/database/system-work';
import { addDays, cairoDayStart, cairoToday, dayToDate } from '../../src/platform/time/day';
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
 * The whole journey of the apps, in order, against the running service:
 * sign in -> profiles -> program -> a day -> marks -> streak -> rule, sacraments, late marks
 * -> progress and medals -> notifications -> Church Admin sync -> linking and review -> refresh,
 * plus every refusal on the way.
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
  let guardianAccountId: string;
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
  /** Invented: the dashboard's own users have a password (S-106). */
  const E2E_ADMIN_PASSWORD = 'invented-e2e-pass-1';
  /** Another system admin, made straight through the service (not part of the recording). */
  const systemAdminSessionE2e = async (email: string) => {
    const admins = app.get(SystemAdminsService);
    const invite = await admins.createInvite(null, email, 'admin');
    return admins.acceptInvite(invite.token, E2E_ADMIN_PASSWORD);
  };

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
      guardianAccountId = res.body.account_id;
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
      expect(first.body).toMatchObject({
        id: minaOp,
        stage: 'primary',
        features: ['leaderboard', 'library', 'notebook'],
      });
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
      // The first complete day plants a seed at once (the owner's tree rules, 27 November 2026).
      expect(done.body.progress.tree).toMatchObject({
        stage: 1,
        shape: 'seed',
        shape_part: 1,
        shape_parts: 2,
        endures_days: 7,
        thirst: { level: 1, state: 'watered' },
        planted_on: today,
      });

      const read = await day('Day after marks');
      expect(read.body).toEqual(done.body);
    });

    it('applies a retried op_id once and returns the first answer', async () => {
      const opId = randomUUID();
      const first = await mark('Marked', { op_id: opId, item: 'prayer_terce', value: 1 });
      const retry = await mark('Same op_id again (offline retry): first answer, no change', {
        op_id: opId,
        item: 'prayer_terce',
        value: 1,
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

    it('reads the week strip and the account screen', async () => {
      const week = await api.call('readDays', {
        example: 'The last seven days: complete, marked or neither',
        params: { profile_id: mina.id, week_start: addDays(today, -6), today },
      });
      expect(week.body.items).toHaveLength(7);
      expect(week.body.items[6]).toEqual({ day: today, complete: true, marked: true });
      const about = await api.call('about', {
        example: 'About her profile (a development profile: no class yet)',
        params: { profile_id: mina.id },
      });
      expect(about.body).toMatchObject({ classes: [], servants: [] });
    });

    it('earns medals a few seconds after the marks that reach them', async () => {
      // Nine complete days before today, then today completed through the API.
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
          data: [9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => ({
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
      expect(res.body.earned.map((m: { key: string }) => m.key)).toEqual([
        'streak_7',
        'complete_10',
      ]);
      expect(res.body.locked.length).toBeGreaterThan(0);
    });

    it('grows the tree at the nightly close and counts its thirst by the hour', async () => {
      const child = await api.call('createDevProfile', {
        example: 'Created',
        body: {
          op_id: randomUUID(),
          display_name: 'بيشوي ماهر',
          stage: 'primary',
          role: 'guardian',
        },
      });
      const id = child.body.id as string;
      const since = dayToDate(addDays(today, -3));
      const { programVersionId } = await asSystem(owner, DEV_TENANT_ID, async (tx) => {
        await tx.enrollment.updateMany({
          where: { profileId: id },
          data: { levelSince: since, startedAt: since },
        });
        return tx.enrollment.findFirstOrThrow({ where: { profileId: id } });
      });
      // Complete 3 and 2 days ago; yesterday missed. The nightly close then runs.
      await asSystem(owner, DEV_TENANT_ID, (tx) =>
        tx.dayLog.createMany({
          data: [3, 2].map((n) => ({
            tenantId: DEV_TENANT_ID,
            profileId: id,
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
          app.get(NotebookService).rebuildProgress(DEV_TENANT_ID, id),
        );
      await app.get(NightlyClose).closeThrough(addDays(today, -1));

      const thirsty = await api.call('readProgress', {
        example: 'A thirsty tree: yesterday was missed, thirst counted by the hour',
        params: { profile_id: id },
      });
      const startedAt = cairoDayStart(today);
      expect(thirsty.body.tree).toMatchObject({
        stage: 2,
        shape: 'seed',
        shape_part: 2,
        days_on_tree: 2,
        next_stage_from: 3,
        endures_days: 7,
        thirsty: true,
        dead: false,
        thirst: {
          state: 'thirsty',
          since: startedAt.toISOString(),
          dies_at: new Date(startedAt.getTime() + 7 * 24 * 3_600_000).toISOString(),
        },
      });
      const { hours, level } = thirsty.body.tree.thirst as { hours: number; level: number };
      expect(level).toBe(Math.floor(hours / 12) + 1); // 7 days: a level every 12 hours

      let watered: { body: { progress: { tree: unknown } } } | undefined;
      for (const [item, value] of [
        ['prayer_prime', 1],
        ['prayer_compline', 1],
        ['bible', 2],
      ] as const) {
        watered = await api.call('mark', {
          example:
            item === 'bible'
              ? 'Marked: the day is complete, the tree is watered at once'
              : 'Marked',
          params: { profile_id: id, today },
          body: { op_id: randomUUID(), item, value },
        });
      }
      expect(watered!.body.progress.tree).toMatchObject({
        stage: 2,
        thirsty: false,
        thirst: { level: 1, state: 'watered', hours: 0, since: null, dies_at: null },
      });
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

    it('reads and changes the push reminder of each item', async () => {
      const reminders = await api.call('readItemReminders', {
        example: "Every item at the stage's time",
        params: { profile_id: mina.id },
      });
      expect(reminders.body.items).toContainEqual({
        key: 'prayer_prime',
        enabled: true,
        time: '06:00',
        default_time: '06:00',
      });
      const changed = await api.call('setItemReminders', {
        example: 'Bible at 07:00, sext off',
        params: { profile_id: mina.id },
        body: {
          op_id: randomUUID(),
          items: [
            { key: 'bible', enabled: true, time: '07:00' },
            { key: 'prayer_sext', enabled: false },
          ],
        },
      });
      expect(changed.body.items).toContainEqual({
        key: 'bible',
        enabled: true,
        time: '07:00',
        default_time: '21:00',
      });
      const refused = await api.call('setItemReminders', {
        example: '422 an item the stage does not offer',
        params: { profile_id: mina.id },
        body: { op_id: randomUUID(), items: [{ key: 'psalm', enabled: true }] },
      });
      expect(refused.status).toBe(422);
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

  describe('10. Church Admin sync, linking and review', () => {
    const KEY = { 'X-Integration-Key': process.env.INTEGRATION_API_KEY! };
    const CHURCH = process.env.INTEGRATION_TENANT_ID!;
    const AT = '2026-11-21T09:00:00Z';
    let servantBearer: string;
    let servantProfile: string;
    let guardian2: string;
    let guardian1Account: string;
    let cohortId: string;
    let minaLinked: string;

    const sync = (
      key: 'integrationCohort' | 'integrationPerson' | 'integrationAssignment' | 'integrationUser',
      example: string,
      params: Record<string, string>,
      body: object,
    ) => api.call(key, { example, params, body: { updated_at: AT, ...body }, headers: KEY });
    const person = (ref: string, over: object = {}) =>
      sync(
        'integrationPerson',
        `Person ${ref}`,
        { person_ref: ref },
        {
          name: 'مينا عادل فهيم',
          gender: 'male',
          birth_date: '2015-03-14',
          study_year: 4,
          family_ref: 'fam-1',
          phones: { self: [], father: ['01012345678'], mother: [] },
          ...over,
        },
      );
    const member = (ref: string) =>
      sync(
        'integrationAssignment',
        `Membership of ${ref}`,
        { assignment_ref: `m-${ref}` },
        {
          kind: 'membership',
          person_ref: ref,
          cohort_ref: 'class-4a',
        },
      );

    it('the Church Admin backend syncs cohorts, people, memberships, a servant and his user', async () => {
      const refused = await api.call('integrationPerson', {
        example: '401 without the server key',
        params: { person_ref: '5512' },
        body: { name: 'مينا عادل فهيم', updated_at: AT },
      });
      expect(refused.status).toBe(401);

      expect(
        (
          await sync(
            'integrationCohort',
            'Service',
            { cohort_ref: 'svc-primary' },
            { name: 'خدمة ابتدائي', kind: 'service' },
          )
        ).status,
      ).toBe(200);
      const cls = await sync(
        'integrationCohort',
        'Class under its service',
        { cohort_ref: 'class-4a' },
        { name: 'فصل رابعة ابتدائي', kind: 'class', parent_ref: 'svc-primary', study_year: 4 },
      );
      expect(cls.body).toEqual({ ref: 'class-4a', applied: true, state: 'active' });

      const mina = await person('5512');
      expect(mina.body).toEqual({ person_ref: '5512', applied: true, state: 'active' });
      const again = await person('5512');
      expect(again.body).toMatchObject({ applied: false }); // a repeat changes nothing
      await person('5514', {
        name: 'مريم عادل فهيم',
        gender: 'female',
        birth_date: '2017-01-01',
        study_year: 2,
        phones: {},
      });
      await person('5520', {
        name: 'كيرلس نبيل سمعان',
        family_ref: 'fam-2',
        phones: { father: ['01055550000'] },
      });
      await person('5530', {
        name: 'جورج سامي لبيب',
        family_ref: 'fam-3',
        birth_date: '2015-09-09',
        phones: { mother: ['01066660000'] },
      });
      const twins = {
        birth_date: '2016-05-10',
        family_ref: 'fam-7',
        study_year: 3,
        phones: { father: ['01077770000'] },
      };
      await person('7001', { ...twins, name: 'ماركس عادل جرجس' });
      await person('7002', { ...twins, name: 'مارقص عادل جرجس' });
      await person('900', {
        name: 'بيشوي سمير حنا',
        study_year: null,
        family_ref: null,
        phones: {},
      });
      for (const ref of ['5512', '5514', '5520', '5530'])
        expect((await member(ref)).status).toBe(200);

      const servant = await sync(
        'integrationAssignment',
        'Servant of the class (view, set_rule)',
        { assignment_ref: 'a-900' },
        {
          kind: 'servant',
          person_ref: '900',
          cohort_ref: 'class-4a',
          scope: { gender: null, study_year: null },
          permissions: ['view', 'set_rule'],
        },
      );
      expect(servant.body).toEqual({ ref: 'a-900', applied: true, state: 'active' });

      const early = await sync(
        'integrationUser',
        '202 user whose person has not arrived',
        { uid: 'uid-early' },
        { person_ref: 'p-later', state: 'approved' },
      );
      expect(early.status).toBe(202);
      const user = await sync(
        'integrationUser',
        'Approved servant: provisioned',
        { uid: 'uid-servant-e2e' },
        { person_ref: '900', email: 'servant@example.test', state: 'approved' },
      );
      expect(user.body).toEqual({ uid: 'uid-servant-e2e', applied: true, state: 'provisioned' });
      cohortId = (
        await asSystem(owner, CHURCH, (tx) =>
          tx.cohort.findFirstOrThrow({ where: { externalRef: 'class-4a' } }),
        )
      ).id;
    });

    it('the servant signs in to Church Admin and opens his own notebook', async () => {
      const res = await api.call('exchange', {
        example: 'Church Admin: servant provisioned by the sync',
        body: { id_token: churchAdminToken(), client_app: 'church-admin' },
      });
      expect(res.status).toBe(200);
      servantBearer = res.body.access_token;
      const profiles = await api.call('listProfiles', {
        example: 'Church Admin: the servant profile',
        bearer: servantBearer,
      });
      expect(profiles.body.items).toEqual([
        expect.objectContaining({ role: 'self', stage: 'servant' }),
      ]);
      servantProfile = profiles.body.items[0].id;
    });

    it('a guardian links a child by his data, and is offered the sibling', async () => {
      guardian1Account = guardianAccountId;
      const linked = await api.call('join', {
        example: 'High: linked at once (provisional)',
        body: {
          op_id: randomUUID(),
          name: 'مينا عادل فهيم',
          birth_date: '2015-03-14',
          phone: '01012345678',
        },
      });
      expect(linked.body).toMatchObject({
        outcome: 'linked',
        profile_id: expect.any(String),
        choices: null,
      });
      minaLinked = linked.body.profile_id;

      const suggestions = await api.call('suggestions', { example: 'The sister, by first name' });
      expect(suggestions.body.items).toEqual([
        expect.objectContaining({ first_name: 'مريم', sibling_of: minaLinked }),
      ]);
      const accepted = await api.call('acceptSuggestion', {
        example: 'Sibling linked (provisional)',
        params: { suggestion_id: suggestions.body.items[0].id },
        body: { op_id: randomUUID() },
      });
      expect(accepted.body.outcome).toBe('linked');

      const pending = await api.call('join', {
        example: 'Medium: waiting for the servant',
        body: {
          op_id: randomUUID(),
          name: 'كيرلس نبيل سمعان',
          birth_date: '2015-03-14',
          phone: '01299999999',
        },
      });
      expect(pending.body).toMatchObject({ outcome: 'pending', profile_id: null });
      const unknown = await api.call('join', {
        example: 'Weak: not found, talk to your servant',
        body: {
          op_id: randomUUID(),
          name: 'بولا ماجد عزيز',
          birth_date: '2013-01-01',
          phone: '01288888888',
        },
      });
      expect(unknown.body).toEqual({
        outcome: 'not_found',
        profile_id: null,
        request_id: null,
        choices: null,
      });
    });

    it('twins: the guardian is asked which one, then answers', async () => {
      await api
        .call('emulatorSignIn', {
          example: 'Another guardian on the emulator',
          body: { returnSecureToken: true },
        })
        .then(async (signIn) => {
          const session = await api.call('exchange', {
            example: 'Makhdoum app: a second guardian',
            body: { id_token: signIn.body.idToken, client_app: 'makhdoum-app' },
          });
          guardian2 = session.body.access_token;
        });
      const entry = { name: 'مارقس عادل جرجس', birth_date: '2016-05-10', phone: '01077770000' };
      const asked = await api.call('join', {
        example: 'Twins: which one?',
        body: { op_id: randomUUID(), ...entry },
        bearer: guardian2,
      });
      expect(asked.body).toEqual({
        outcome: 'which_one',
        profile_id: null,
        request_id: null,
        choices: ['ماركس', 'مارقص'],
      });
      const answered = await api.call('join', {
        example: 'Twins: the answer links the chosen one',
        body: { op_id: randomUUID(), ...entry, choice: 'مارقص' },
        bearer: guardian2,
      });
      expect(answered.body.outcome).toBe('linked');
    });

    it('the servant reviews the link requests of his class', async () => {
      const refused = await api.call('linkRequests', {
        example: '403 a makhdoum-app session',
        params: { cohort_id: cohortId },
      });
      expect(refused.status).toBe(403);
      const list = await api.call('linkRequests', {
        example: 'Provisional links and a pending request',
        params: { cohort_id: cohortId },
        bearer: servantBearer,
      });
      expect(list.status).toBe(200);
      const items = list.body.items as { id: string; held: { person_ref: string }[] }[];
      const byRef = (ref: string) => items.find((i) => i.held.some((h) => h.person_ref === ref))!;
      expect(byRef('5512')).toMatchObject({
        state: 'provisional',
        tier: 'high',
        held: [expect.objectContaining({ phone_matches: 'father' })],
      });

      const rejected = await api.call('rejectLink', {
        example: 'Provisional link rejected (its marks are deleted)',
        params: { link_request_id: byRef('5514').id },
        body: { op_id: randomUUID() },
        bearer: servantBearer,
      });
      expect(rejected.body.state).toBe('rejected');
      const all = await api.call('approveAll', {
        example: 'Every high-tier link confirmed',
        params: { cohort_id: cohortId },
        body: { op_id: randomUUID() },
        bearer: servantBearer,
      });
      expect(all.body).toEqual({ approved: 1 });
      const approved = await api.call('approveLink', {
        example: 'Pending request approved: the guardian is linked',
        params: { link_request_id: byRef('5520').id },
        body: { op_id: randomUUID() },
        bearer: servantBearer,
      });
      expect(approved.body.state).toBe('approved');
    });

    it('a class invite matches inside the class, with the tier raised', async () => {
      const invite = await api.call('invite', {
        example: 'Invite token for the class',
        params: { cohort_id: cohortId },
        body: { op_id: randomUUID() },
        bearer: servantBearer,
      });
      expect(invite.body).toEqual({ token: expect.any(String), expires_at: expect.any(String) });
      const joined = await api.call('join', {
        example: 'With a class invite: name and birth date are enough',
        body: {
          op_id: randomUUID(),
          name: 'جورج سامي لبيب',
          birth_date: '2015-09-09',
          phone: '01299990000',
          invite: invite.body.token,
        },
        bearer: guardian2,
      });
      expect(joined.body.outcome).toBe('linked');
      const bad = await api.call('join', {
        example: '422 an altered invite',
        body: {
          op_id: randomUUID(),
          name: 'جورج سامي لبيب',
          birth_date: '2015-09-09',
          phone: '01299990000',
          invite: `${invite.body.token}x`,
        },
        bearer: guardian2,
      });
      expect(bad.status).toBe(422);
    });

    it('a person writes their own profile from the class link; it opens at once', async () => {
      const signIn = await api.call('emulatorSignIn', {
        example: 'A girl with her own phone, on the emulator',
        body: { returnSecureToken: true },
      });
      const session = await api.call('exchange', {
        example: 'Makhdoum app: her own account',
        body: { id_token: signIn.body.idToken, client_app: 'makhdoum-app' },
      });
      const katrine = session.body.access_token as string;
      const invite = await api.call('invite', {
        example: 'Invite token for the class',
        params: { cohort_id: cohortId },
        body: { op_id: randomUUID() },
        bearer: servantBearer,
      });
      const written = await api.call('join', {
        example: 'Her own profile from the class link: it opens at once',
        body: {
          op_id: randomUUID(),
          name: 'كاترين فادي لطيف',
          birth_date: '2013-03-03',
          phone: '01223456789',
          gender: 'female',
          study_year: 8,
          mother_phone: '01009876543',
          invite: invite.body.token,
        },
        bearer: katrine,
      });
      expect(written.body).toMatchObject({ outcome: 'linked', profile_id: expect.any(String) });
      const mine = await api.call('myJoinRequests', {
        example: 'Her request: opened from the class link',
        bearer: katrine,
      });
      expect(mine.body.items[0]).toMatchObject({
        state: 'approved',
        source: 'written',
        profile_id: written.body.profile_id,
      });
    });

    it('the servant opens his notebook from the makhdoum app with a code', async () => {
      const code = await api.call('claimCode', {
        example: 'A code for 10 minutes',
        params: { profile_id: servantProfile },
        body: { op_id: randomUUID() },
        bearer: servantBearer,
      });
      expect(code.body.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      const claimed = await api.call('claim', {
        example: 'Claimed: the profile opens as self',
        body: { op_id: randomUUID(), code: code.body.code },
      });
      expect(claimed.body).toEqual({ profile_id: servantProfile, role: 'self' });
      const reused = await api.call('claim', {
        example: '422 a used code',
        body: { op_id: randomUUID(), code: code.body.code },
        bearer: guardian2,
      });
      expect(reused.status).toBe(422);
    });

    it('a guardian leaves a profile, but never takes its last link', async () => {
      const left = await api.call('removeLink', {
        example: 'My link removed (204)',
        params: { profile_id: servantProfile, account_id: guardian1Account },
      });
      expect(left.status).toBe(204);
      const last = await api.call('removeLink', {
        example: '409 the last link of a profile',
        params: { profile_id: minaLinked, account_id: guardian1Account },
      });
      expect(last.status).toBe(409);
    });

    it('the servant follows his class, a makhdoum and his day; the owner sees who follows him', async () => {
      const cohorts = await api.call('listCohorts', {
        example: 'My cohorts',
        bearer: servantBearer,
      });
      expect(cohorts.body.items).toContainEqual(
        expect.objectContaining({ id: cohortId, ref: 'class-4a' }),
      );
      const summary = await api.call('cohortSummary', {
        example: 'Class follow-up',
        params: { cohort_id: cohortId },
        bearer: servantBearer,
      });
      expect(summary.body.items).toContainEqual(
        expect.objectContaining({ person_ref: '5512', linked: true }),
      );
      const person = await api.call('personSummary', {
        example: 'Linked makhdoum: progress only',
        params: { person_ref: '5512' },
        bearer: servantBearer,
      });
      expect(person.body).toMatchObject({ person_ref: '5512', linked: true, stage: 'primary' });
      const unknown = await api.call('personSummary', {
        example: '404 person not synced yet',
        params: { person_ref: 'nobody' },
        bearer: servantBearer,
      });
      expect(unknown.body.error.code).toBe('person_not_synced');
      const day = await api.call('personDay', {
        example: 'His day, read-only',
        params: { person_ref: '5512', today },
        bearer: servantBearer,
      });
      expect(day.body).toMatchObject({ day: today, editable: false });
      const days = await api.call('personDays', {
        example: 'His last seven days',
        params: { person_ref: '5512', week_start: addDays(today, -6), today },
        bearer: servantBearer,
      });
      expect(days.body.items).toHaveLength(7);
      const medals = await api.call('personMedals', {
        example: 'His medals: earned, and how far he is from the others',
        params: { person_ref: '5512' },
        bearer: servantBearer,
      });
      expect(medals.body).toMatchObject({ earned: expect.any(Array), locked: expect.any(Array) });
      const followers = await api.call('followers', {
        example: 'His servant, and when he last looked',
        params: { profile_id: minaLinked },
      });
      expect(followers.body.items).toContainEqual(
        expect.objectContaining({
          name: 'بيشوي سمير حنا',
          role: 'servant',
          last_viewed_at: expect.any(String),
        }),
      );
    });

    it('the servant sets the rule and the level, and encourages', async () => {
      const rule = await api.call('personRule', {
        example: "The stage's rule and the items it offers",
        params: { person_ref: '5512' },
        bearer: servantBearer,
      });
      expect(rule.body.source).toBe('program');
      const weekdays = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        items: [{ key: 'bible', target: 3 }],
      }));
      const set = await api.call('setPersonRule', {
        example: 'A new rule from today',
        params: { person_ref: '5512' },
        body: { op_id: randomUUID(), effective_date: today, weekdays },
        bearer: servantBearer,
      });
      expect(set.body).toMatchObject({
        source: 'personal',
        set_by: { kind: 'account', name: 'بيشوي سمير حنا' },
      });
      const past = await api.call('setPersonRule', {
        example: '422 a rule that starts in the past',
        params: { person_ref: '5512' },
        body: { op_id: randomUUID(), effective_date: addDays(today, -1), weekdays },
        bearer: servantBearer,
      });
      expect(past.status).toBe(422);
      const level = await api.call('setPersonLevel', {
        example: 'Level 2, part 1, from tomorrow',
        params: { person_ref: '5512' },
        body: { op_id: randomUUID(), level: 2, part: 1 },
        bearer: servantBearer,
      });
      expect(level.body).toMatchObject({ level: 2, part: 1, complete_days: 0 });
      const encouraged = await api.call('encourage', {
        example: 'Encouragement, with an unlinked member skipped',
        params: { cohort_id: cohortId },
        body: { op_id: randomUUID(), person_refs: ['5512', '5530x'], text: 'وحشتنا يا بطل' },
        bearer: servantBearer,
      });
      expect(encouraged.body).toEqual({
        sent: ['5512'],
        skipped: [{ person_ref: '5530x', reason: 'outside_assignment' }],
      });
    });

    it('the Church Admin backend: sacrament dates, reconciliation, counts and ping', async () => {
      const dates = await api.call('integrationSacraments', {
        example: 'Dates from Church Admin',
        params: { person_ref: '5512' },
        body: { sacraments: [{ kind: 'confession', date: addDays(today, -3) }] },
        headers: KEY,
      });
      expect(dates.body).toEqual({ person_ref: '5512', added: 1, waiting: false });
      const early = await api.call('integrationSacraments', {
        example: '202 kept until the person arrives',
        params: { person_ref: 'p-not-yet' },
        body: { sacraments: [{ kind: 'communion', date: addDays(today, -2) }] },
        headers: KEY,
      });
      expect(early.status).toBe(202);
      expect(early.body).toEqual({ person_ref: 'p-not-yet', added: 0, waiting: true });
      const run = await api.call('reconcile', {
        example: 'Last page: one missing, the rest held',
        body: {
          run_id: randomUUID(),
          kind: 'cohort',
          items: [
            { ref: 'svc-primary', updated_at: AT },
            { ref: 'class-4a', updated_at: AT },
            { ref: 'class-9z', updated_at: AT },
          ],
          last_page: true,
        },
        headers: KEY,
      });
      expect(run.body).toEqual({ missing: ['class-9z'], stale: [], extra: [], done: true });
      const counts = await api.call('integrationCounts', {
        example: 'What the Core holds',
        headers: KEY,
      });
      expect(counts.body).toMatchObject({ cohorts: 2 });
      const ping = await api.call('ping', {
        example: 'No URL on this server: skipped',
        headers: KEY,
      });
      expect(ping.body).toEqual({
        status: 'skipped',
        http_status: null,
        error: 'no URL configured',
      });
    });

    it('the priest adds a book to the library; the child opens and finishes it', async () => {
      const servantAdds = await api.call('libraryAdd', {
        example: '403 a servant who is not the priest',
        body: {
          op_id: randomUUID(),
          title: 'بستان الرهبان',
          drive_url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view',
        },
        bearer: servantBearer,
      });
      expect(servantAdds.status).toBe(403);
      // For this step he also holds the priest's role; it is removed at the end.
      await sync(
        'integrationAssignment',
        "The priest's role",
        { assignment_ref: 'a-900-priest' },
        { kind: 'priest', person_ref: '900' },
      );
      const book = await api.call('libraryAdd', {
        example: 'A book for the whole church, with a push',
        body: {
          op_id: randomUUID(),
          title: 'بستان الرهبان',
          author: 'آباء البرية',
          category: 'سير القديسين',
          pages: 240,
          note: 'اقرأوا فصل كل يوم',
          drive_url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing',
          stages: [],
          notify: true,
          notify_text: 'كتاب جميل للصوم، اقروه سوا',
        },
        bearer: servantBearer,
      });
      expect(book.body).toMatchObject({ drive_file_id: '1AbCdEfGhIjKlMnOpQrStUvWxYz' });
      const badLink = await api.call('libraryAdd', {
        example: '422 not a Google Drive file',
        body: { op_id: randomUUID(), title: 'كتاب', drive_url: 'https://example.com/book.pdf' },
        bearer: servantBearer,
      });
      expect(badLink.status).toBe(422);
      const shelf = await api.call('shelf', {
        example: 'One new book',
        params: { profile_id: minaLinked },
      });
      expect(shelf.body.items).toEqual([
        expect.objectContaining({ id: book.body.id, fresh: true, opened: false }),
      ]);
      const opened = await api.call('readBook', {
        example: 'Opened, at page 42',
        params: { profile_id: minaLinked, book_id: book.body.id },
        body: { op_id: randomUUID(), page: 42 },
      });
      expect(opened.body).toMatchObject({ opened: true, page: 42, finished: false });
      const finished = await api.call('readBook', {
        example: 'Finished',
        params: { profile_id: minaLinked, book_id: book.body.id },
        body: { op_id: randomUUID(), finished: true },
      });
      expect(finished.body).toMatchObject({ finished: true, page: 42 });
      const list = await api.call('libraryList', {
        example: 'One book: opened by one, finished by one',
        bearer: servantBearer,
      });
      expect(list.body.items[0]).toMatchObject({ opened_count: 1, finished_count: 1 });
      const removed = await api.call('libraryRemove', {
        example: 'Removed from every shelf',
        params: { book_id: book.body.id },
        bearer: servantBearer,
      });
      expect(removed.status).toBe(204);
      // A deletion is a newer record: the same updated_at as the role would be a repeat.
      const unassigned = await sync(
        'integrationAssignment',
        "The priest's role removed",
        { assignment_ref: 'a-900-priest' },
        { kind: 'priest', person_ref: '900', deleted: true, updated_at: '2026-11-21T10:00:00Z' },
      );
      expect(unassigned.body).toEqual({ ref: 'a-900-priest', applied: true, state: 'removed' });
    });

    it('the child asks to change his data; the servant approves and rejects', async () => {
      const asked = await api.call('askEdit', {
        example: 'A new school year and the father’s number',
        params: { profile_id: minaLinked },
        body: {
          op_id: randomUUID(),
          changes: { study_year: 5, father_phone: '01112345678' },
          note: 'نجحت وطلعت خامسة',
        },
      });
      expect(asked.body).toMatchObject({ state: 'pending', changes: { study_year: 5 } });
      const busy = await api.call('askEdit', {
        example: '409 one request already waits',
        params: { profile_id: minaLinked },
        body: { op_id: randomUUID(), changes: { study_year: 6 } },
      });
      expect(busy.status).toBe(409);
      const waiting = await api.call('cohortEdits', {
        example: 'One request: asked next to held',
        params: { cohort_id: cohortId },
        bearer: servantBearer,
      });
      expect(waiting.body.items).toEqual([
        expect.objectContaining({ id: asked.body.id, person_ref: '5512' }),
      ]);
      const approved = await api.call('approveEdit', {
        example: 'Approved: sent to Church Admin to change its record',
        params: { edit_request_id: asked.body.id },
        body: { op_id: randomUUID() },
        bearer: servantBearer,
      });
      expect(approved.body).toMatchObject({ state: 'approved', applied_in: 'church_admin' });

      const second = await api.call('askEdit', {
        example: 'Another name',
        params: { profile_id: minaLinked },
        body: { op_id: randomUUID(), changes: { name: 'مينا عادل فهيم جرجس' } },
      });
      const rejected = await api.call('rejectEdit', {
        example: 'Rejected with a reason',
        params: { edit_request_id: second.body.id },
        body: { op_id: randomUUID(), reason: 'كلمني الأول' },
        bearer: servantBearer,
      });
      expect(rejected.body).toMatchObject({ state: 'rejected', reason: 'كلمني الأول' });
      const third = await api.call('askEdit', {
        example: 'The mother’s number',
        params: { profile_id: minaLinked },
        body: { op_id: randomUUID(), changes: { mother_phone: '01223456789' } },
      });
      const withdrawn = await api.call('withdrawEdit', {
        example: 'Withdrawn by the person',
        params: { profile_id: minaLinked, edit_request_id: third.body.id },
        body: { op_id: randomUUID() },
      });
      expect(withdrawn.body.state).toBe('withdrawn');
      const mine = await api.call('myEdits', {
        example: 'Withdrawn, rejected and approved',
        params: { profile_id: minaLinked },
      });
      expect(mine.body.items.map((i: { state: string }) => i.state)).toEqual([
        'withdrawn',
        'rejected',
        'approved',
      ]);
    });

    it('the child sees his school year’s board; the servant sees his people’s', async () => {
      const own = await api.call('leaderboard', {
        example: 'His school year, this school year',
        params: { profile_id: minaLinked },
      });
      expect(own.body).toMatchObject({
        study_year: 4,
        period: 'year',
        rules: { mark: 1, complete_day: 2, finished_book: 10 },
        me: expect.objectContaining({ rank: expect.any(Number) }),
      });
      const followed = await api.call('servantLeaderboard', {
        example: 'School year 4, one of the years of his class',
        params: { study_year: '4' },
        bearer: servantBearer,
      });
      expect(followed.body.study_years).toContain(4);
      expect(followed.body.study_year).toBe(4);
      expect(followed.body.items).toContainEqual(expect.objectContaining({ person_ref: '5512' }));
    });

    it('the dashboard: its own sign-in, its admins, switches, settings and numbers', async () => {
      // The dashboard has its own users (S-106): a Firebase token never opens it.
      const viaFirebase = await api.call('exchange', {
        example: '403 the dashboard signs in with its own password',
        body: {
          id_token: emulatorIdToken(CHURCH_ADMIN_PROJECT, 'uid-admin-e2e'),
          client_app: 'core-admin',
        },
      });
      expect(viaFirebase.status).toBe(403);
      // The first owner: the server command makes his invite; he chooses his password.
      const ownerEmail = 'owner.e2e@example.test';
      const invite = await app.get(SystemAdminsService).createInvite(null, ownerEmail, 'owner');
      const accepted = await api.call('adminAcceptInvite', {
        example: 'The owner chooses his password',
        body: { token: invite.token, password: E2E_ADMIN_PASSWORD },
      });
      expect(accepted.status).toBe(200);
      const wrong = await api.call('adminSignIn', {
        example: '401 a wrong password',
        body: { email: ownerEmail, password: 'not-the-password' },
      });
      expect(wrong.status).toBe(401);
      const session = await api.call('adminSignIn', {
        example: 'Email and password',
        body: { email: ownerEmail, password: E2E_ADMIN_PASSWORD },
      });
      const adminBearer = session.body.access_token as string;
      const me = await api.call('adminMe', { example: 'The owner', bearer: adminBearer });
      expect(me.body).toMatchObject({ email: ownerEmail, role: 'owner' });
      const churches = await api.call('adminChurches', {
        example: 'Every church on the server',
        bearer: adminBearer,
      });
      expect(churches.body.items.map((c: { id: string }) => c.id)).toContain(CHURCH);
      const helper = await api.call('adminInvite', {
        example: 'The owner invites an admin',
        body: { op_id: randomUUID(), email: 'helper.e2e@example.test' },
        bearer: adminBearer,
      });
      expect(helper.status).toBe(201);
      const admins = await api.call('adminList', {
        example: 'The admins and the pending invites',
        bearer: adminBearer,
      });
      expect(admins.body.invites).toHaveLength(1);
      const revoked = await api.call('adminRevokeInvite', {
        example: 'The owner takes the invite back',
        params: { invite_id: helper.body.id },
        bearer: adminBearer,
      });
      expect(revoked.status).toBe(204);
      const changedPassword = await api.call('adminChangePassword', {
        example: 'A new password: a new session',
        body: {
          op_id: randomUUID(),
          current_password: E2E_ADMIN_PASSWORD,
          new_password: `${E2E_ADMIN_PASSWORD}-2`,
        },
        bearer: adminBearer,
      });
      expect(changedPassword.status).toBe(200);
      const owned = changedPassword.body.access_token as string;
      const otherAdmin = (await systemAdminSessionE2e('second.e2e@example.test')).accountId;
      const disabled = await api.call('adminSetState', {
        example: 'The owner disables an admin',
        params: { account_id: otherAdmin },
        body: { op_id: randomUUID(), state: 'disabled' },
        bearer: owned,
      });
      expect(disabled.body).toMatchObject({ state: 'disabled' });

      const refused = await api.call('adminFeatures', {
        example: '403 a Church Admin session',
        params: { church: CHURCH },
        bearer: servantBearer,
      });
      expect(refused.status).toBe(403);

      const table = await api.call('adminFeatures', {
        params: { church: CHURCH },
        example: 'Church, stages and services',
        bearer: owned,
      });
      expect(table.body.features.map((f: { key: string }) => f.key)).toEqual([
        'competitions',
        'leaderboard',
        'library',
        'notebook',
      ]);
      const service = (
        await asSystem(owner, CHURCH, (tx) =>
          tx.cohort.findFirstOrThrow({ where: { externalRef: 'svc-primary' } }),
        )
      ).id;
      const on = await api.call('setServiceFeature', {
        example: 'Competitions on for one service',
        params: { church: CHURCH, cohort_id: service, feature_key: 'competitions' },
        body: { op_id: randomUUID(), enabled: true },
        bearer: owned,
      });
      expect(on.body).toEqual({
        scope: 'service',
        ref: service,
        feature_key: 'competitions',
        enabled: true,
      });
      const stage = await api.call('setStageFeature', {
        example: 'Competitions on for the prep stage',
        params: { church: CHURCH, stage: 'prep', feature_key: 'competitions' },
        body: { op_id: randomUUID(), enabled: true },
        bearer: owned,
      });
      expect(stage.status).toBe(200);
      const church = await api.call('setChurchFeature', {
        example: 'Competitions off for the church (the default)',
        params: { church: CHURCH, feature_key: 'competitions' },
        body: { op_id: randomUUID(), enabled: false },
        bearer: owned,
      });
      expect(church.status).toBe(200);

      const setting = await api.call('getSetting', {
        example: 'The minimum study year for an own account',
        params: { church: CHURCH, setting_key: 'min_independent_study_year' },
        bearer: owned,
      });
      expect(setting.body).toEqual({ key: 'min_independent_study_year', value: 6 });
      const changed = await api.call('setSetting', {
        example: 'From the first prep year',
        params: { church: CHURCH, setting_key: 'min_independent_study_year' },
        body: { op_id: randomUUID(), value: 7 },
        bearer: owned,
      });
      expect(changed.body.value).toBe(7);
      const bad = await api.call('setSetting', {
        example: '422 a value that does not fit',
        params: { church: CHURCH, setting_key: 'min_independent_study_year' },
        body: { op_id: randomUUID(), value: 'seven' },
        bearer: owned,
      });
      expect(bad.status).toBe(422);

      const integrity = await api.call('integrity', {
        params: { church: CHURCH },
        example: 'Row counts for the restore drill',
        bearer: owned,
      });
      // Nobody in this church has marked a day yet in the journey: latest_day is null.
      expect(integrity.body.tables).toContainEqual({ table: 'profile', rows: expect.any(Number) });

      const stats = await api.call('adminStats', {
        example: 'The last 30 days',
        params: { church: CHURCH, from: addDays(today, -29), to: today },
        bearer: owned,
      });
      expect(stats.body.days).toHaveLength(30);
      expect(stats.body.totals.profiles).toBeGreaterThan(0);
      const badRange = await api.call('adminStats', {
        example: '422 the end is before the start',
        params: { church: CHURCH, from: today, to: addDays(today, -1) },
        bearer: owned,
      });
      expect(badRange.status).toBe(422);

      await app.get(TrafficCounter).flush();
      const traffic = await api.call('adminTraffic', {
        example: 'The last 7 days',
        params: { from: addDays(today, -6), to: today },
        bearer: owned,
      });
      expect(traffic.body.days).toHaveLength(7);
      expect(traffic.body.days[6].requests).toBeGreaterThan(0);

      const people = await api.call('adminPeople', {
        example: 'The first page',
        params: { church: CHURCH, limit: '50' },
        bearer: owned,
      });
      expect(people.body.total).toBeGreaterThan(0);
      expect(people.body.items[0]).toEqual(
        expect.objectContaining({ name: expect.any(String), linked: expect.any(Boolean) }),
      );

      const ping = await api.call('adminPing', {
        params: { church: CHURCH },
        example: 'No URL on this server: skipped',
        bearer: owned,
      });
      expect(ping.body).toEqual({
        status: 'skipped',
        http_status: null,
        error: 'no URL configured',
      });
    });

    it("a guardian deletes his child's data", async () => {
      const wrong = await api.call('deleteData', {
        example: '422 the confirmation is not the first name',
        params: { profile_id: minaLinked },
        body: { op_id: randomUUID(), confirm: 'غلط' },
      });
      expect(wrong.status).toBe(422);
      const res = await api.call('deleteData', {
        example: 'Deleted: what was removed',
        params: { profile_id: minaLinked },
        body: { op_id: randomUUID(), confirm: 'مينا' },
      });
      expect(res.status).toBe(200);
      expect(res.body.removed).toMatchObject({ links: 1 });
    });
  });

  describe('11. refresh and revocation', () => {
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

  describe('12. a person’s own account', () => {
    const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    let profileId: string;
    let deviceId: string;

    it('signs in afresh and opens a profile', async () => {
      const signIn = await api.call('emulatorSignIn', {
        example: 'Another anonymous user on the emulator',
        body: { returnSecureToken: true },
      });
      const session = await api.call('exchange', {
        example: 'Makhdoum app: a second person signs in',
        body: { id_token: signIn.body.idToken, client_app: 'makhdoum-app' },
      });
      api.bearer = session.body.access_token;
      const created = await api.call('createDevProfile', {
        example: 'Her own profile',
        body: {
          op_id: randomUUID(),
          display_name: 'مريم فادي',
          stage: 'university',
          role: 'self',
          birth_date: '2004-02-02',
          gender: 'female',
        },
      });
      profileId = created.body.id;
      const device = await api.call('registerDevice', {
        example: 'Her phone',
        body: {
          op_id: randomUUID(),
          push_token: 'e2e-fcm-token-of-the-second-person',
          platform: 'ios',
        },
      });
      deviceId = device.body.id;
    });

    it('sets deacon, married and a photo', async () => {
      const facts = await api.call('setFacts', {
        example: 'Married since 2024',
        params: { profile_id: profileId },
        body: { op_id: randomUUID(), married: true, marriage_date: '2024-06-01' },
      });
      expect(facts.body).toMatchObject({ married: true, marriage_date: '2024-06-01' });
      const photo = await api.call('setPhoto', {
        example: 'A JPEG',
        params: { profile_id: profileId, op_id: randomUUID() },
        raw: { contentType: 'image/jpeg', bytes: JPEG },
      });
      expect(photo.body).toMatchObject({ content_type: 'image/jpeg', size: JPEG.length });
      const read = await api.call('readFacts', {
        example: 'With the photo',
        params: { profile_id: profileId },
      });
      expect(read.body.photo_updated_at).toEqual(expect.any(String));
      const image = await api.call('readPhoto', {
        example: 'The image',
        params: { profile_id: profileId },
      });
      expect(image.status).toBe(200);
      const removed = await api.call('deletePhoto', {
        example: 'Removed',
        params: { profile_id: profileId },
      });
      expect(removed.status).toBe(204);
    });

    it('signs out on the server, then deletes the account', async () => {
      const out = await api.call('signOut', {
        example: 'Signed out, with this install',
        body: { op_id: randomUUID(), device_id: deviceId },
      });
      expect(out.status).toBe(204);
      const deleted = await api.call('deleteAccount', {
        example: 'Deleted: her own profile went with it',
        body: { op_id: randomUUID(), confirm: 'DELETE' },
      });
      expect(deleted.body).toEqual({ profiles_deleted: 1, profiles_emptied: 0, profiles_left: 0 });
    });
  });
});
