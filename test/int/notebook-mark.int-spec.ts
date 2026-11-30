import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { Outbox } from '../../src/platform/outbox/outbox';
import { addDays, cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

describe('S-015 mark an item', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = () => cairoToday();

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

  async function child(name = 'مينا عادل') {
    const me = await signedInAccount(app, owner);
    const profileId = randomUUID();
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', me.bearer)
      .send({ op_id: profileId, display_name: name, stage: 'primary', role: 'guardian' })
      .expect(201);
    return { ...me, profileId };
  }

  const mark = (
    c: { bearer: string; profileId: string },
    body: { item: string; value: number; op_id?: string },
    day = today(),
  ) =>
    http(app)
      .post(`/v1/profiles/${c.profileId}/days/${day}/marks`)
      .set('Authorization', c.bearer)
      .send({ op_id: randomUUID(), ...body });

  const value = (body: { items: { key: string; value: number }[] }, key: string) =>
    body.items.find((i) => i.key === key)?.value;

  /** Reads what is stored, as the table owner in system mode for the dev church. */
  const stored = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
    asSystem(owner, DEV_TENANT_ID, fn);

  it('returns the updated day, and completes it once every core item is done', async () => {
    const c = await child();
    const first = await mark(c, { item: 'prayer_prime', value: 1 }).expect(200);
    expect(value(first.body, 'prayer_prime')).toBe(1);
    expect(first.body).toMatchObject({ day: today(), editable: true, complete: false });

    await mark(c, { item: 'prayer_compline', value: 1 }).expect(200);
    const done = await mark(c, { item: 'bible', value: 2 }).expect(200);
    expect(done.body.complete).toBe(true);

    // Reading the day gives the same state.
    const read = await http(app)
      .get(`/v1/profiles/${c.profileId}/days/${today()}`)
      .set('Authorization', c.bearer)
      .expect(200);
    expect(read.body).toEqual(done.body);
  });

  it('writes day_log, mark_event and day.marked together', async () => {
    const c = await child();
    const opId = randomUUID();
    await mark(c, { item: 'jesus_prayer', value: 5, op_id: opId }).expect(200);
    const log = await stored((tx) => tx.dayLog.findMany());
    const events = await stored((tx) => tx.markEvent.findMany());
    const outbox = await stored((tx) => tx.outbox.findMany({ where: { type: 'day.marked' } }));
    expect(log[0]?.marks).toEqual({ jesus_prayer: 5 });
    expect(events).toEqual([expect.objectContaining({ opId, item: 'jesus_prayer', value: 5 })]);
    expect(outbox[0]?.payload).toEqual({
      profile_id: c.profileId,
      day: today(),
      item: 'jesus_prayer',
      value: 5,
      complete: false,
    });
  });

  it('keeps nothing when any part of the mark fails', async () => {
    const c = await child();
    const publish = jest
      .spyOn(Outbox.prototype, 'publish')
      .mockRejectedValueOnce(new Error('outbox unavailable'));
    try {
      await mark(c, { item: 'bible', value: 1 }).expect(500);
    } finally {
      publish.mockRestore();
    }
    const counts = await stored(async (tx) => ({
      days: await tx.dayLog.count(),
      marks: await tx.markEvent.count(),
      events: await tx.outbox.count({ where: { type: 'day.marked' } }),
    }));
    expect(counts).toEqual({ days: 0, marks: 0, events: 0 });
  });

  it('applies the same op_id once and answers it with the first result', async () => {
    const c = await child();
    const opId = randomUUID();
    const first = await mark(c, { item: 'bible', value: 1, op_id: opId }).expect(200);
    await mark(c, { item: 'bible', value: 2 }).expect(200); // a later, different mark
    const again = await mark(c, { item: 'bible', value: 1, op_id: opId }).expect(200);
    expect(again.body).toEqual(first.body);
    await expect(stored((tx) => tx.markEvent.count())).resolves.toBe(2);
    await expect(stored((tx) => tx.outbox.count({ where: { type: 'day.marked' } }))).resolves.toBe(
      2,
    );
  });

  it('applies the same op_id once even when both copies arrive together', async () => {
    const c = await child();
    const opId = randomUUID();
    const [a, b] = await Promise.all([
      mark(c, { item: 'jesus_prayer', value: 3, op_id: opId }),
      mark(c, { item: 'jesus_prayer', value: 3, op_id: opId }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(b.body).toEqual(a.body);
    await expect(stored((tx) => tx.markEvent.count())).resolves.toBe(1);
  });

  it('caps a value above the target and refuses a negative one', async () => {
    const c = await child();
    const capped = await mark(c, { item: 'bible', value: 7 }).expect(200);
    expect(value(capped.body, 'bible')).toBe(2);
    const negative = await mark(c, { item: 'bible', value: -1 }).expect(422);
    expect(negative.body.error.details.fields[0].field).toBe('value');
  });

  it("refuses an item that is not in that day's rule with 422", async () => {
    const c = await child();
    const res = await mark(c, { item: 'psalm', value: 1 }).expect(422);
    expect(res.body.error.code).toBe('validation_failed');
    expect(res.body.error.details.fields[0].field).toBe('item');
    await expect(stored((tx) => tx.markEvent.count())).resolves.toBe(0);
  });

  it('answers 409 for a day that is not editable and 422 for a future day', async () => {
    const c = await child();
    const past = await mark(c, { item: 'bible', value: 1 }, addDays(today(), -2)).expect(409);
    expect(past.body.error.code).toBe('conflict');
    await mark(c, { item: 'bible', value: 1 }, addDays(today(), 1)).expect(422);
  });

  it("answers 403 for another account's profile", async () => {
    const mine = await child('مينا عادل');
    const theirs = await child('بولا سمير');
    await mark(
      { bearer: mine.bearer, profileId: theirs.profileId },
      { item: 'bible', value: 1 },
    ).expect(403);
  });
});
