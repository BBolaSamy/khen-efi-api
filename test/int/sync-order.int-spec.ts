import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../../src/bootstrap';
import { asSystem, ownerClient, resetDatabase } from './db';
import { CHURCH_ID, integrationPut, personBody } from './integration';

const AT = '2026-11-21T09:00:00Z';

/** One small church, as Church Admin would send it: path and body of each PUT. */
const RECORDS: { path: string; body: object }[] = [
  { path: 'cohorts/svc-primary', body: { name: 'خدمة ابتدائي', kind: 'service' } },
  {
    path: 'cohorts/class-4a',
    body: { name: 'رابعة', kind: 'class', parent_ref: 'svc-primary', study_year: 4 },
  },
  {
    path: 'cohorts/class-5b',
    body: { name: 'خامسة', kind: 'class', parent_ref: 'svc-primary', study_year: 5 },
  },
  { path: 'people/5512', body: personBody({ study_year: null }) },
  {
    path: 'people/5514',
    body: personBody({ name: 'مريم عادل فهيم', gender: 'female', study_year: null }),
  },
  {
    path: 'people/900',
    body: personBody({ name: 'بيشوي سمير حنا', study_year: null, family_ref: null, phones: {} }),
  },
  {
    path: 'people/902',
    body: personBody({ name: 'يوحنا فايز داود', study_year: null, family_ref: null, phones: {} }),
  },
  { path: 'users/uid-900', body: { person_ref: '900', state: 'approved' } },
  {
    path: 'assignments/m-5512',
    body: { kind: 'membership', person_ref: '5512', cohort_ref: 'class-4a' },
  },
  {
    path: 'assignments/m-5514',
    body: { kind: 'membership', person_ref: '5514', cohort_ref: 'class-5b' },
  },
  {
    path: 'assignments/a-900',
    body: {
      kind: 'servant',
      person_ref: '900',
      cohort_ref: 'svc-primary',
      scope: { gender: 'male' },
      permissions: ['view', 'set_rule'],
    },
  },
  { path: 'assignments/a-902', body: { kind: 'priest', person_ref: '902' } },
];

describe('S-053 records that arrive before what they point to', () => {
  let app: INestApplication;
  let owner: PrismaClient;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createApp();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await owner.$disconnect();
  });

  /** Everything the sync wrote, without generated ids or times. */
  async function snapshot() {
    return asSystem(owner, CHURCH_ID, async (tx) => {
      const profiles = await tx.profile.findMany({ include: { phones: true, accounts: true } });
      const ref = new Map(profiles.map((p) => [p.id, p.personRef]));
      const cohorts = await tx.cohort.findMany();
      const cref = new Map(cohorts.map((c) => [c.id, c.externalRef]));
      const enrollments = await tx.enrollment.findMany({
        include: { programVersion: { include: { program: true } } },
        orderBy: { startedAt: 'desc' },
      });
      const stageOf = (id: string) =>
        enrollments.find((e) => e.profileId === id)?.programVersion.program.stage ?? null;
      const sort = <T>(rows: T[]) => rows.map((r) => JSON.stringify(r)).sort();
      return {
        profiles: sort(
          profiles.map((p) => ({
            ref: p.personRef,
            name: p.displayName,
            state: p.state,
            stage: stageOf(p.id),
            phones: p.phones.map((h) => `${h.relation}:${h.phoneHash}`).sort(),
            links: p.accounts.map((a) => a.role),
          })),
        ),
        cohorts: sort(
          cohorts.map((c) => [c.externalRef, c.name, c.kind, c.parentRef, c.studyYear, c.state]),
        ),
        members: sort(
          (await tx.cohortMember.findMany()).map((m) => [
            m.assignmentRef,
            cref.get(m.cohortId),
            ref.get(m.profileId),
          ]),
        ),
        supervision: sort(
          (await tx.supervision.findMany()).map((s) => [
            s.assignmentRef,
            ref.get(s.profileId),
            s.scope,
            s.cohortId && cref.get(s.cohortId),
            s.gender,
            s.studyYear,
            s.permissions,
          ]),
        ),
        pending: await tx.pendingRecord.count(),
        syncState: sort(
          (await tx.syncState.findMany()).map((s) => [s.kind, s.ref, s.updatedAt.toISOString()]),
        ),
        identities: (await owner.accountIdentity.findMany()).map((i) => i.subject).sort(),
      };
    });
  }

  async function sendInOrder(order: number[]) {
    await resetDatabase(owner);
    for (const i of order) {
      const { path, body } = RECORDS[i]!;
      const res = await integrationPut(app, path, { updated_at: AT, ...body });
      expect([200, 202]).toContain(res.status);
    }
    return snapshot();
  }

  it('the same records in three different orders give identical tables', async () => {
    const natural = RECORDS.map((_, i) => i);
    const reversed = [...natural].reverse();
    // Assignments and users first, then people, then cohorts with the class before its service.
    const scrambled = [10, 8, 7, 11, 9, 4, 3, 6, 5, 1, 2, 0];

    const a = await sendInOrder(natural);
    expect(a.pending).toBe(0);
    expect(a.members).toHaveLength(2);
    expect(a.supervision).toHaveLength(2);
    await expect(sendInOrder(reversed)).resolves.toEqual(a);
    await expect(sendInOrder(scrambled)).resolves.toEqual(a);
  });

  it('a record waiting for a person or a cohort answers 202', async () => {
    await resetDatabase(owner);
    const membership = await integrationPut(app, 'assignments/m-x', {
      kind: 'membership',
      person_ref: 'nobody',
      cohort_ref: 'class-4a',
      updated_at: AT,
    });
    expect(membership.status).toBe(202);
    expect(membership.body.state).toBe('waiting_for_person');
    await integrationPut(app, 'people/nobody', { ...personBody(), updated_at: AT }).expect(200);
    const again = await asSystem(owner, CHURCH_ID, (tx) => tx.pendingRecord.findFirstOrThrow());
    expect(again).toMatchObject({ waitsKind: 'cohort', waitsRef: 'class-4a' });
  });
});
