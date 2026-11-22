import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { addDays, cairoToday } from '../../src/platform/time/day';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

describe('S-024 confession and communion dates', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const today = cairoToday();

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

  async function child() {
    const me = await signedInAccount(app, owner);
    const profileId = randomUUID();
    await http(app)
      .post('/v1/dev/profiles')
      .set('Authorization', me.bearer)
      .send({ op_id: profileId, display_name: 'مريم عادل', stage: 'prep', role: 'guardian' })
      .expect(201);
    return { ...me, profileId };
  }

  const record = (c: { bearer: string; profileId: string }, body: Record<string, unknown>) =>
    http(app)
      .post(`/v1/profiles/${c.profileId}/sacraments`)
      .set('Authorization', c.bearer)
      .send({ op_id: randomUUID(), ...body });

  it('records a communion in the last 90 days and a confession today, with the last dates', async () => {
    const c = await child();
    const communion = await record(c, { kind: 'communion', date: addDays(today, -6) }).expect(200);
    expect(communion.body).toEqual({
      kind: 'communion',
      date: addDays(today, -6),
      source: 'self',
      last_confession: null,
      last_communion: addDays(today, -6),
    });
    const confession = await record(c, { kind: 'confession', date: today }).expect(200);
    expect(confession.body).toMatchObject({
      last_confession: today,
      last_communion: addDays(today, -6),
    });
  });

  it('refuses other dates with 422', async () => {
    const c = await child();
    const old = await record(c, { kind: 'communion', date: addDays(today, -91) }).expect(422);
    expect(old.body.error.details.fields[0].field).toBe('date');
    await record(c, { kind: 'confession', date: addDays(today, -1) }).expect(422);
    await record(c, { kind: 'communion', date: addDays(today, 1) }).expect(422);
    await expect(stored((tx) => tx.sacramentEvent.count())).resolves.toBe(0);
  });

  it('keeps one date per kind and day, and one effect per op_id', async () => {
    const c = await child();
    const opId = randomUUID();
    await record(c, { op_id: opId, kind: 'communion', date: today }).expect(200);
    await record(c, { op_id: opId, kind: 'communion', date: today }).expect(200);
    await record(c, { kind: 'communion', date: today }).expect(200); // same date, new op_id
    await expect(stored((tx) => tx.sacramentEvent.count())).resolves.toBe(1);
    await expect(
      stored((tx) => tx.outbox.count({ where: { type: 'sacrament.recorded' } })),
    ).resolves.toBe(1);
  });

  it('emits sacrament.recorded with the date and source only', async () => {
    const c = await child();
    await record(c, { kind: 'confession', date: today }).expect(200);
    const event = await stored((tx) =>
      tx.outbox.findFirstOrThrow({ where: { type: 'sacrament.recorded' } }),
    );
    expect(event.payload).toEqual({
      profile_id: c.profileId,
      kind: 'confession',
      date: today,
      source: 'self',
    });
  });

  it('accepts no free text', async () => {
    const c = await child();
    const res = await record(c, {
      kind: 'confession',
      date: today,
      note: 'any text about the confession',
    }).expect(422);
    expect(res.body.error.details.fields.map((f: { field: string }) => f.field)).toEqual(['note']);
    await expect(stored((tx) => tx.sacramentEvent.count())).resolves.toBe(0);
  });

  it('does not change the day, the streak or the tree', async () => {
    const c = await child();
    const read = () =>
      http(app)
        .get(`/v1/profiles/${c.profileId}/days/${today}`)
        .set('Authorization', c.bearer)
        .expect(200);
    const before = await read();
    await record(c, { kind: 'confession', date: today }).expect(200);
    await record(c, { kind: 'communion', date: today }).expect(200);
    const after = await read();
    expect(after.body).toEqual(before.body);
    await expect(stored((tx) => tx.dayLog.count())).resolves.toBe(0);
    await expect(stored((tx) => tx.progress.count())).resolves.toBe(0);
  });
});
