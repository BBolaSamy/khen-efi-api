import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createApp } from '../../src/bootstrap';
import { DEV_TENANT_ID } from '../../src/modules/identity';
import { ProgramsService } from '../../src/modules/programs';
import { deniedWords } from '../../src/modules/programs/domain/templates';
import { UnitOfWork } from '../../src/platform/database/unit-of-work';
import * as logging from '../../src/platform/logging/logger';
import { OutboxWorker } from '../../src/platform/outbox/outbox.worker';
import { signedInAccount } from './auth';
import { asSystem, ownerClient, resetDatabase } from './db';
import { http } from './http';

describe('S-041 notification templates per stage', () => {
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

  const request = (
    profileId: string,
    input: Omit<Parameters<ProgramsService['requestNotification']>[0], 'profileId'>,
  ) =>
    app
      .get(UnitOfWork)
      .run({ tenantId: DEV_TENANT_ID, profileId }, () =>
        app.get(ProgramsService).requestNotification({ profileId, ...input }),
      );

  it("writes the stage's template, after the owner's first name", async () => {
    const c = await child();
    await request(c.profileId, {
      kind: 'level_up',
      template: 'level_up',
      params: { level: 2, part: 1 },
    });
    await app.get(OutboxWorker).drain(50);
    const item = await stored((tx) => tx.inboxItem.findFirstOrThrow());
    expect(item).toMatchObject({
      kind: 'level_up',
      title: 'مريم',
      body: 'مريم، مبروك! وصلت المستوى 2، الجزء 1',
    });
  });

  it('falls back to the default text and warns when the version has no template', async () => {
    const c = await child();
    const v1 = await owner.programVersion.findFirstOrThrow({
      where: { version: 1, program: { stage: 'prep' } },
    });
    await stored((tx) =>
      tx.enrollment.updateMany({
        where: { profileId: c.profileId },
        data: { programVersionId: v1.id },
      }),
    );
    const warn = jest.spyOn(logging.logger, 'warn');
    try {
      const text = await app
        .get(UnitOfWork)
        .run({ tenantId: DEV_TENANT_ID, profileId: c.profileId }, () =>
          app.get(ProgramsService).compose(c.profileId, 'medal'),
        );
      expect(text.body).toBe('مريم، مبروك! كسبت ميدالية جديدة');
      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({ template: 'medal' }),
        'notification template missing: using the default',
      );
    } finally {
      warn.mockRestore();
    }
  });

  it('no seeded template of any stage uses a word of blame or loss', async () => {
    const versions = await owner.programVersion.findMany({ where: { version: 3 } });
    expect(versions).toHaveLength(5);
    for (const v of versions) {
      const templates = (v.definition as { notifications: Record<string, string> }).notifications;
      for (const [kind, text] of Object.entries(templates)) {
        expect({ kind, denied: deniedWords(text) }).toEqual({ kind, denied: [] });
      }
    }
  });

  it('groups notifications of one key into one inbox item, with one push', async () => {
    const c = await child();
    const medal = (key: string) =>
      request(c.profileId, {
        kind: 'medal',
        template: 'medal',
        data: { medal_keys: key },
        dedupeKey: 'medals:2026-11-21',
        groupTemplate: 'medals',
        groupParams: { count: 2 },
      });
    await medal('streak_7');
    await app.get(OutboxWorker).drain(50);
    await medal('fruit_1');
    await app.get(OutboxWorker).drain(50);

    const items = await stored((tx) => tx.inboxItem.findMany());
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      body: 'مريم، مبروك! كسبت 2 ميداليات جديدة النهارده',
      data: { medal_keys: 'streak_7,fruit_1' },
    });
    await expect(
      stored((tx) => tx.outbox.count({ where: { type: 'notification.push' } })),
    ).resolves.toBe(1);
  });
});
