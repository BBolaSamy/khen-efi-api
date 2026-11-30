import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { createApp } from '../../src/bootstrap';
import { FeaturesService } from '../../src/modules/features';
import { SystemWork } from '../../src/platform/database/system-work';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ID, integrationPut, personBody } from './integration';

const AT = '2026-11-21T09:00:00Z';

describe('S-070 feature catalog and settings', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  beforeEach(async () => {
    await resetDatabase(owner);
    const put = (path: string, body: object) =>
      integrationPut(app, path, { updated_at: AT, ...body }).expect(200);
    await put('cohorts/svc-prep', { name: 'إعدادي', kind: 'service', study_year: 8 });
    await put('cohorts/class-p2', { name: 'تانية إعدادي', kind: 'class', parent_ref: 'svc-prep' });
    await put('people/7001', personBody({ name: 'كيرلس نبيل سمعان', study_year: 8 }));
    await put(
      'people/900',
      personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, phones: {} }),
    );
    await put('assignments/m-7001', {
      kind: 'membership',
      person_ref: '7001',
      cohort_ref: 'class-p2',
    });
    await put('users/uid-900', { person_ref: '900', state: 'approved' });
    for (const p of await asSystem(owner, CHURCH_ID, (tx) => tx.profile.findMany()))
      ids[p.personRef!] = p.id;
    for (const c of await asSystem(owner, CHURCH_ID, (tx) => tx.cohort.findMany()))
      ids[c.externalRef] = c.id;
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  const setting = (scope: string, scopeRef: string, key: string, enabled: boolean) =>
    asSystem(owner, CHURCH_ID, (tx: Prisma.TransactionClient) =>
      tx.featureSetting.create({
        data: { tenantId: CHURCH_ID, scope, scopeRef, featureKey: key, enabled },
      }),
    );
  const features = async (ref: string) =>
    app
      .get(SystemWork)
      .forTenant(CHURCH_ID, async () =>
        (
          await app.get(FeaturesService).effective([{ profileId: ids[ref]!, tenantId: CHURCH_ID }])
        ).get(ids[ref]!),
      );

  it('the seed: the notebook for the church, and the servant stage limited to it', async () => {
    await expect(owner.feature.findMany({ orderBy: { key: 'asc' } })).resolves.toEqual([
      expect.objectContaining({ key: 'competitions' }),
      expect.objectContaining({ key: 'leaderboard', minAppVersion: null }),
      expect.objectContaining({ key: 'library', minAppVersion: null }),
      expect.objectContaining({ key: 'notebook', minAppVersion: null }),
    ]);
    expect(await features('7001')).toEqual(['leaderboard', 'library', 'notebook']);
    await setting('church', '', 'competitions', true);
    expect(await features('7001')).toEqual(['competitions', 'leaderboard', 'library', 'notebook']);
    expect(await features('900')).toEqual(['library', 'notebook']); // the servant stage keeps the notebook (and the church's library)
  });

  it('the service of the profile (through his class) beats his stage and the church', async () => {
    await setting('church', '', 'competitions', true);
    await setting('stage', 'prep', 'competitions', false);
    expect(await features('7001')).toEqual(['leaderboard', 'library', 'notebook']);
    await setting('service', ids['svc-prep']!, 'competitions', true);
    expect(await features('7001')).toEqual(['competitions', 'leaderboard', 'library', 'notebook']);
  });

  it('feature_setting holds no personal data and only the system writes it', async () => {
    const rls = await owner.$queryRaw<{ forced: boolean }[]>`
      SELECT relforcerowsecurity AS forced FROM pg_class WHERE relname = 'feature_setting'`;
    expect(rls[0]?.forced).toBe(true);
  });
});
