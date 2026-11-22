import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { SundayReminders } from '../../src/modules/notebook/application/sunday-reminders';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { dayToDate } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

/** 12:10 Cairo (winter, UTC+2) on these Sundays of November 2026. */
const FIRST_SUNDAY_NOON = new Date('2026-11-01T10:10:00Z');
const SECOND_SUNDAY_NOON = new Date('2026-11-08T10:10:00Z');
const MONDAY_NOON = new Date('2026-11-09T10:10:00Z');

describe('S-044 Sunday reminders', () => {
  let app: INestApplication;
  let owner: PrismaClient;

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

  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, DEV_TENANT_ID, fn);
  const remind = async (at: Date) => {
    const asked = await app.get(SundayReminders).remind(at);
    for (let i = 0; i < 3; i++) await app.get(OutboxWorker).drain(500);
    return asked;
  };
  const kinds = async (profileId: string) =>
    (await stored((tx) => tx.inboxItem.findMany({ where: { profileId } })))
      .map((i) => i.kind)
      .sort();

  async function child(dates: { kind: string; date: string; source?: string }[] = []) {
    const me = await signedInAccount(app, owner);
    const profileId = randomUUID();
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', me.bearer)
      .send({ op_id: profileId, display_name: 'مارك سامح', stage: 'prep', role: 'guardian' })
      .expect(201);
    await stored((tx) =>
      tx.sacramentEvent.createMany({
        data: dates.map((d) => ({
          tenantId: DEV_TENANT_ID,
          profileId,
          kind: d.kind,
          date: dayToDate(d.date),
          source: d.source ?? 'self',
        })),
      }),
    );
    return { ...me, profileId };
  }

  it('reminds of communion after a week without one, and nothing more on that Sunday', async () => {
    const none = await child();
    const recent = await child([{ kind: 'communion', date: '2026-11-05' }]);
    await remind(SECOND_SUNDAY_NOON);
    expect(await kinds(none.profileId)).toEqual(['communion_reminder']);
    expect(await kinds(recent.profileId)).toEqual([]);

    await remind(SECOND_SUNDAY_NOON);
    expect(await kinds(none.profileId)).toEqual(['communion_reminder']);
  });

  it('reminds of confession on the first Sunday after a month without one', async () => {
    const c = await child([{ kind: 'communion', date: '2026-10-31' }]);
    await remind(FIRST_SUNDAY_NOON);
    expect(await kinds(c.profileId)).toEqual(['confession_reminder']);
    const item = await stored((tx) => tx.inboxItem.findFirstOrThrow());
    expect(item.body.startsWith('مارك، ')).toBe(true);
  });

  it("counts dates recorded by Church Admin like the makhdoum's own", async () => {
    const c = await child([
      { kind: 'communion', date: '2026-10-30', source: 'church_admin' },
      { kind: 'confession', date: '2026-10-20', source: 'church_admin' },
    ]);
    await remind(FIRST_SUNDAY_NOON);
    expect(await kinds(c.profileId)).toEqual([]);
  });

  it('does nothing on a day that is not Sunday', async () => {
    await child();
    await expect(remind(MONDAY_NOON)).resolves.toBe(0);
  });
});
