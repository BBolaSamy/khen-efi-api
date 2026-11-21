import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../../src/bootstrap';
import { verify } from '../../src/modules/integration/domain/core-events';
import { LevelUp, MedalAwarded } from '../../src/modules/progress';
import { UnitOfWork } from '../../src/platform/database/unit-of-work';
import { Outbox } from '../../src/platform/outbox/outbox';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { asSystem, ownerClient, resetDatabase } from './db';
import { FakeChurchAdmin } from './fake-church-admin';
import { CHURCH_ID, integrationPut, personBody } from './integration';

const SECRET = 'parish-app-webhook-secret-0123456789abcdef';

describe('S-079 events for external projects', () => {
  const parish = new FakeChurchAdmin();
  let app: INestApplication;
  let owner: PrismaClient;
  let mina: string;

  beforeAll(async () => {
    await parish.start();
    owner = ownerClient();
    await owner.clientApp.deleteMany({ where: { key: 'parish-app' } });
    await owner.clientApp.create({
      data: {
        key: 'parish-app',
        name: 'An external parish project',
        firebaseProjectId: 'demo-parish',
        scopes: [],
        accountCreation: 'provisioned',
        webhookUrl: parish.url,
        webhookSecret: SECRET,
        webhookEvents: ['level.up'],
      },
    });
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    await integrationPut(app, 'people/5512', {
      ...personBody(),
      updated_at: '2026-11-21T09:00:00Z',
    }).expect(200);
    mina = (
      await asSystem(owner, CHURCH_ID, (tx) =>
        tx.profile.findFirstOrThrow({ where: { personRef: '5512' } }),
      )
    ).id;
    parish.received.length = 0;
    parish.statuses = [];
  });

  afterAll(async () => {
    await owner.clientApp.deleteMany({ where: { key: 'parish-app' } });
    await app.close();
    await owner.$disconnect();
    await parish.stop();
  });

  const publish = async () => {
    await app.get(UnitOfWork).run({ tenantId: CHURCH_ID, profileId: mina }, async () => {
      await app
        .get(Outbox)
        .publish(LevelUp, { profile_id: mina, level: 2, part: 1, from_level: 1, from_part: 3 });
      await app
        .get(Outbox)
        .publish(MedalAwarded, {
          profile_id: mina,
          medal_key: 'streak_7',
          awarded_on: '2026-11-21',
        });
    });
    for (let i = 0; i < 4; i++) await app.get(OutboxWorker).drain(200);
  };

  it('sends only the events the app asked for, signed with its own secret', async () => {
    await publish();
    expect(parish.envelopes()).toEqual([
      {
        id: expect.stringMatching(/^evt_/),
        type: 'level.up',
        occurred_at: expect.any(String),
        data: { person_ref: '5512', level: 2, part: 1 },
      },
    ]);
    const [got] = parish.received;
    const ts = Number(got!.headers['x-core-timestamp']);
    expect(
      verify(got!.body, ts, String(got!.headers['x-core-signature']), SECRET, new Date()),
    ).toBe(true);
    const delivery = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.webhookDelivery.findFirstOrThrow({ where: { type: 'level.up' } }),
    );
    expect(delivery).toMatchObject({ target: 'parish-app', status: 'delivered', attempts: 1 });
  });

  it('carries the person_ref and the event, nothing else personal', async () => {
    await owner.clientApp.update({
      where: { key: 'parish-app' },
      data: { webhookEvents: ['level.up', 'medal.awarded'] },
    });
    try {
      await publish();
      const data = parish.envelopes().map((e) => Object.keys(e.data).sort());
      expect(data).toEqual(
        expect.arrayContaining([
          ['level', 'part', 'person_ref'],
          ['awarded_on', 'medal_key', 'person_ref'],
        ]),
      );
      expect(JSON.stringify(parish.envelopes())).not.toContain('مينا');
    } finally {
      await owner.clientApp.update({
        where: { key: 'parish-app' },
        data: { webhookEvents: ['level.up'] },
      });
    }
  });

  it('retries a failed delivery like any other', async () => {
    parish.statuses = [503];
    await publish();
    const delivery = await asSystem(owner, CHURCH_ID, (tx) =>
      tx.webhookDelivery.findFirstOrThrow({ where: { type: 'level.up' } }),
    );
    expect(delivery).toMatchObject({ status: 'pending', attempts: 1 });
  });
});
