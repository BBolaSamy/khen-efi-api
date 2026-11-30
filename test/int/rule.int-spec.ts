import { keptFastOn, metanoiasApply } from '../../src/platform/time/coptic';
import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { NotebookService } from '../../src/modules/notebook';
import { UnitOfWork } from '../../src/platform/database/unit-of-work';
import { addDays, cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

type Weekdays = { key: string; target: number }[][];

describe('S-017 rule versions', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();
  const todayWeekday = new Date(`${today}T00:00:00Z`).getUTCDay();

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(() => resetDatabase(owner));

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  async function child() {
    const me = await signedInAccount(app, owner);
    const profileId = randomUUID();
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', me.bearer)
      .send({ op_id: profileId, display_name: 'مينا عادل', stage: 'primary', role: 'guardian' })
      .expect(201);
    return { ...me, profileId };
  }

  /** Prime and Bible every day, except today's weekday: compline and 3 metanoias. */
  function ruleWithSpecialToday(): Weekdays {
    return Array.from({ length: 7 }, (_, weekday) =>
      weekday === todayWeekday
        ? [
            { key: 'prayer_compline', target: 1 },
            { key: 'metanoia', target: 3 },
          ]
        : [
            { key: 'prayer_prime', target: 1 },
            { key: 'bible', target: 1 },
          ],
    );
  }

  const setRule = (
    c: { profileId: string; accountId: string },
    weekdays: Weekdays,
    effectiveDate = today,
  ) =>
    app.get(UnitOfWork).run({ tenantId: DEV_TENANT_ID, profileId: c.profileId }, () =>
      app.get(NotebookService).setRule({
        tenantId: DEV_TENANT_ID,
        profileId: c.profileId,
        effectiveDate,
        weekdays,
        setByAccountId: c.accountId,
      }),
    );

  const readDay = (c: { bearer: string; profileId: string }, day = today) =>
    http(app).get(`/v1/profiles/${c.profileId}/days/${day}`).set('Authorization', c.bearer);

  const keys = (body: { items: { key: string }[] }) => body.items.map((i) => i.key);

  it("returns the program's rule when there is no personal one", async () => {
    const c = await child();
    const res = await http(app)
      .get(`/v1/profiles/${c.profileId}/rule`)
      .set('Authorization', c.bearer)
      .expect(200);
    expect(res.body).toMatchObject({
      source: 'program',
      set_by: { kind: 'program', account_id: null },
      effective_date: null,
    });
    expect(res.body.weekdays).toHaveLength(7);
    expect(res.body.weekdays[0].items).toHaveLength(11);
  });

  it('a personal rule decides the items and targets of each weekday, and says who set it', async () => {
    const c = await child();
    await setRule(c, ruleWithSpecialToday());

    const rule = await http(app)
      .get(`/v1/profiles/${c.profileId}/rule`)
      .set('Authorization', c.bearer)
      .expect(200);
    expect(rule.body).toMatchObject({
      source: 'personal',
      set_by: { kind: 'account', account_id: c.accountId },
      effective_date: today,
    });
    expect(rule.body.weekdays[todayWeekday].items).toEqual([
      { key: 'prayer_compline', type: 'check', target: 1, core: true },
      { key: 'metanoia', type: 'count', target: 3, core: false },
    ]);

    const day = await readDay(c).expect(200);
    expect(keys(day.body)).toEqual(['prayer_compline', 'metanoia']);
  });

  it("refuses a mark on a program item that is not in that day's rule", async () => {
    const c = await child();
    await setRule(c, ruleWithSpecialToday());
    const res = await http(app)
      .post(`/v1/profiles/${c.profileId}/days/${today}/marks`)
      .set('Authorization', c.bearer)
      .send({ op_id: randomUUID(), item: 'bible', value: 1 })
      .expect(422);
    expect(res.body.error.details.fields[0].field).toBe('item');
  });

  it('a day keeps the rule it was judged by when a newer rule is added', async () => {
    const c = await child();
    const first = await setRule(c, ruleWithSpecialToday());
    expect(first.source).toBe('personal');
    await http(app)
      .post(`/v1/profiles/${c.profileId}/days/${today}/marks`)
      .set('Authorization', c.bearer)
      .send({ op_id: randomUUID(), item: 'metanoia', value: 1 })
      .expect(200);
    const firstRuleId = (await asSystem(owner, DEV_TENANT_ID, (tx) => tx.dayLog.findFirstOrThrow()))
      .ruleVersionId;
    expect(firstRuleId).not.toBeNull();

    // A second rule from today: every weekday prime only.
    await setRule(
      c,
      Array.from({ length: 7 }, () => [{ key: 'prayer_prime', target: 1 }]),
    );
    const kept = await readDay(c).expect(200);
    expect(keys(kept.body)).toEqual(['prayer_compline', 'metanoia']);
    const stored = await asSystem(owner, DEV_TENANT_ID, (tx) => tx.dayLog.findFirstOrThrow());
    expect(stored.ruleVersionId).toBe(firstRuleId);

    // The rule endpoint shows the newest one.
    const rule = await http(app)
      .get(`/v1/profiles/${c.profileId}/rule`)
      .set('Authorization', c.bearer)
      .expect(200);
    expect(rule.body.weekdays[0].items.map((i: { key: string }) => i.key)).toEqual([
      'prayer_prime',
    ]);
  });

  it('a past day with no marks follows the rule in force on that day', async () => {
    const c = await child();
    await setRule(c, ruleWithSpecialToday(), addDays(today, 1));
    const past = await readDay(c, addDays(today, -1)).expect(200);
    // The program's rule (the personal one starts tomorrow), as the church's calendar keeps it
    // that day: no metanoias on a Saturday or Sunday, the fast only on a fast day (S-089).
    const yesterday = addDays(today, -1);
    const kept = 9 + (metanoiasApply(yesterday) ? 1 : 0) + (keptFastOn(yesterday) ? 1 : 0);
    expect(past.body.items).toHaveLength(kept);
  });

  it('accepts only items of the program, and only a start of today or later', async () => {
    const c = await child();
    const outside = Array.from({ length: 7 }, () => [{ key: 'psalm', target: 1 }]);
    await expect(setRule(c, outside)).rejects.toMatchObject({ code: 'validation_failed' });
    await expect(setRule(c, ruleWithSpecialToday(), addDays(today, -1))).rejects.toMatchObject({
      code: 'validation_failed',
    });
    await expect(asSystem(owner, DEV_TENANT_ID, (tx) => tx.ruleVersion.count())).resolves.toBe(0);
  });
});
