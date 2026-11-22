import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { RateLimiter } from '../../src/platform/rate-limit/rate-limiter';
import { addDays, cairoToday, dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';
import { CHURCH_ID, integrationPut, personBody } from './integration';

const AT = '2026-11-21T09:00:00Z';
const LATER = '2026-11-21T10:00:00Z';

describe('S-074 moving between stages', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();
  let guardian: { bearer: string };
  let mina: string;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    app.get(RateLimiter).reset();
    const put = (path: string, body: object) =>
      integrationPut(app, path, { updated_at: AT, ...body }).expect(200);
    await put('cohorts/class-4a', { name: 'رابعة', kind: 'class', study_year: 4 });
    await put('cohorts/class-p2', { name: 'تانية إعدادي', kind: 'class', study_year: 8 });
    await put('people/5512', personBody());
    await put('assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-4a',
    });
    guardian = await signedInAccount(app, owner);
    mina = (
      await http(app)
        .post('/v1/profiles/join')
        .set('Authorization', guardian.bearer)
        .send({
          op_id: randomUUID(),
          name: 'مينا عادل فهيم',
          birth_date: '2015-03-14',
          phone: '01012345678',
        })
        .expect(200)
    ).body.profile_id;
    // Some history: yesterday complete, a medal, a level.
    await stored(async (tx) => {
      const e = await tx.enrollment.findFirstOrThrow({ where: { profileId: mina } });
      await tx.enrollment.update({ where: { id: e.id }, data: { level: 2, part: 3 } });
      await tx.dayLog.create({
        data: {
          tenantId: CHURCH_ID,
          profileId: mina,
          day: dayToDate(addDays(today, -1)),
          programVersionId: e.programVersionId,
          marks: { bible: 2 },
          complete: true,
        },
      });
      await tx.progress.upsert({
        where: { profileId: mina },
        update: {},
        create: {
          tenantId: CHURCH_ID,
          profileId: mina,
          currentStreak: 4,
          longestStreak: 9,
          completeDays: 30,
          partCompleteDays: 12,
          treeStage: 2,
        },
      });
      await tx.medalAward.create({
        data: {
          tenantId: CHURCH_ID,
          profileId: mina,
          medalKey: 'streak_7',
          awardedOn: dayToDate(addDays(today, -3)),
        },
      });
    });
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, CHURCH_ID, fn);
  const move = async () => {
    await integrationPut(app, 'assignments/m-5512', {
      kind: 'membership',
      person_ref: '5512',
      cohort_ref: 'class-p2',
      updated_at: LATER,
    }).expect(200);
    for (let i = 0; i < 4; i++) await app.get(OutboxWorker).drain(200);
  };
  const snapshot = () =>
    stored(async (tx) => ({
      progress: await tx.progress.findUniqueOrThrow({ where: { profileId: mina } }),
      medals: await tx.medalAward.findMany({
        where: { profileId: mina },
        orderBy: { medalKey: 'asc' },
      }),
      days: await tx.dayLog.findMany({ where: { profileId: mina } }),
    }));

  it('opens the new stage’s enrollment, closes the old one, and keeps history, medals, streak, tree and level', async () => {
    const before = await snapshot();
    const old = await stored((tx) =>
      tx.enrollment.findFirstOrThrow({ where: { profileId: mina } }),
    );
    await move();
    const rows = await stored((tx) =>
      tx.enrollment.findMany({
        where: { profileId: mina },
        orderBy: { startedAt: 'asc' },
        include: { programVersion: { include: { program: true } } },
      }),
    );
    expect(rows.map((r) => [r.programVersion.program.stage, r.endedAt === null])).toEqual([
      ['primary', false],
      ['prep', true],
    ]);
    expect(rows[1]).toMatchObject({ level: 2, part: 3, levelSince: old.levelSince });
    expect(await snapshot()).toEqual(before);
    await expect(owner.outbox.count({ where: { type: 'enrollment.changed' } })).resolves.toBe(2); // first enrollment, then the move
    const picker = await http(app)
      .get('/v1/profiles')
      .set('Authorization', guardian.bearer)
      .expect(200);
    expect(picker.body.items[0].stage).toBe('prep');
  });

  it('from that day the day follows the new stage; past days keep theirs', async () => {
    const primary = (
      await stored((tx) => tx.enrollment.findFirstOrThrow({ where: { profileId: mina } }))
    ).programVersionId;
    await move();
    const prep = (
      await stored((tx) =>
        tx.enrollment.findFirstOrThrow({ where: { profileId: mina, endedAt: null } }),
      )
    ).programVersionId;
    expect(prep).not.toBe(primary);
    const yesterday = await stored((tx) =>
      tx.dayLog.findFirstOrThrow({ where: { profileId: mina } }),
    );
    expect(yesterday.programVersionId).toBe(primary);
    await http(app)
      .post(`/v1/profiles/${mina}/days/${today}/marks`)
      .set('Authorization', guardian.bearer)
      .send({ op_id: randomUUID(), item: 'bible', value: 1 })
      .expect(200);
    const todayLog = await stored((tx) =>
      tx.dayLog.findFirstOrThrow({ where: { profileId: mina, day: dayToDate(today) } }),
    );
    expect(todayLog.programVersionId).toBe(prep);
  });

  it('a personal rule with items the new stage lacks ends on the change date', async () => {
    const servantAccount = (await owner.account.create({ data: {} })).id;
    await stored((tx) =>
      tx.ruleVersion.create({
        data: {
          tenantId: CHURCH_ID,
          profileId: mina,
          effectiveDate: dayToDate(addDays(today, -5)),
          weekdays: Array.from({ length: 7 }, () => [{ key: 'tasbeha', target: 1 }]),
          setByKind: 'account',
          setByAccountId: servantAccount,
        },
      }),
    );
    await move();
    const rule = await http(app)
      .get(`/v1/profiles/${mina}/rule`)
      .set('Authorization', guardian.bearer)
      .expect(200);
    expect(rule.body).toMatchObject({ source: 'program', effective_date: today });
    const versions = await stored((tx) =>
      tx.ruleVersion.findMany({ where: { profileId: mina }, orderBy: { effectiveDate: 'asc' } }),
    );
    expect(versions).toHaveLength(2); // the old one stays for its past days
  });

  it('a personal rule the new stage can hold is kept', async () => {
    const servantAccount = (await owner.account.create({ data: {} })).id;
    await stored((tx) =>
      tx.ruleVersion.create({
        data: {
          tenantId: CHURCH_ID,
          profileId: mina,
          effectiveDate: dayToDate(addDays(today, -5)),
          weekdays: Array.from({ length: 7 }, () => [{ key: 'bible', target: 3 }]),
          setByKind: 'account',
          setByAccountId: servantAccount,
        },
      }),
    );
    await move();
    const rule = await http(app)
      .get(`/v1/profiles/${mina}/rule`)
      .set('Authorization', guardian.bearer)
      .expect(200);
    expect(rule.body.source).toBe('personal');
  });
});
