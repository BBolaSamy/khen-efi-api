import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { NOTEBOOK_READER, NotebookReader } from '../../../platform/ports/notebook-reader';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { IdentityService } from '../../identity';
import { DayClosed, ProgressService } from '../../progress';
import { defineEvent } from '../../../platform/outbox/event';
import { Outbox } from '../../../platform/outbox/outbox';
import { RateLimiter } from '../../../platform/rate-limit/rate-limiter';
import { EncouragementRequested } from '../events';
import { addDays, cairoToday } from '../../../platform/time/day';
import { completeDaysIn, needsEncouragement, pastSacramentPeriod } from '../domain/encouragement';
import { mayFollow } from '../domain/follow';
import { AccessLogRepository } from '../infra/access-log.repository';
import { DailySummaryRepository } from '../infra/daily-summary.repository';
import { EncouragementOpRepository } from '../infra/encouragement-op.repository';
import type { CohortRow } from '../domain/cohort';
import { SupervisionRepository } from '../infra/supervision.repository';
import { ServantAccess } from './servant-access';

/**
 * notebook's `day.marked` (notebook/events.ts). supervision cannot import notebook, so it
 * declares the fields it reads, under the same type.
 */
const DayMarkedNotice = defineEvent<
  'day.marked',
  { profile_id: string; day: string; value: number; complete: boolean }
>('day.marked');

/** notebook's `days.forgotten`: the days a rejected link wrote were deleted. */
const DaysForgottenNotice = defineEvent<'days.forgotten', { profile_id: string; days: string[] }>(
  'days.forgotten',
);

/** The id of the cohort of a service's servants: this prefix and the service's id. */
export const SERVANTS_PREFIX = 'servants-';

function servantsCohort(c: CohortRow): CohortRow {
  return {
    id: `${SERVANTS_PREFIX}${c.id}`,
    ref: `${c.ref}:servants`,
    name: `خدام ${c.name}`,
    kind: 'servants',
    parentRef: c.ref,
    studyYear: null,
    updatedAt: c.updatedAt,
  };
}

const DAY_MS = 24 * 60 * 60_000;

export interface EncourageResult {
  sent: string[];
  skipped: { personRef: string; reason: 'not_linked' | 'outside_assignment' }[];
}

/** One member of a cohort, as his servant sees him: progress only (design section 9). */
export interface MemberSummary {
  personRef: string;
  linked: boolean;
  markedToday: boolean;
  completeDays7d: number;
  streak: number;
  level: number | null;
  part: number | null;
  needsEncouragement: boolean;
  /** The tree's thirst state now: «آخر يوم لشجرته», «شجرته عطشانة» in the class list. */
  treeThirstState: string;
  /** The latest communion, for «ماتناولتش من ٥ أسابيع». */
  lastCommunion: string | null;
}

/**
 * Class follow-up (design section 12, part C): the cohorts a servant may follow, and the
 * summary of each. daily_summary is kept by the handlers below, after each mark and close.
 */
@Injectable()
export class FollowUpService implements OnModuleInit {
  constructor(
    private readonly access: ServantAccess,
    private readonly repo: SupervisionRepository,
    private readonly summaries: DailySummaryRepository,
    private readonly identity: IdentityService,
    private readonly progress: ProgressService,
    private readonly outbox: Outbox,
    private readonly log: AccessLogRepository,
    private readonly limiter: RateLimiter,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly moduleRef: ModuleRef,
    private readonly encouragements: EncouragementOpRepository,
  ) {}

  private reader?: NotebookReader;
  private notebook(): NotebookReader {
    this.reader ??= this.moduleRef.get<NotebookReader>(NOTEBOOK_READER, { strict: false });
    return this.reader;
  }

  onModuleInit(): void {
    this.outbox.on(DayMarkedNotice, 'supervision.daily-summary', async ({ tenantId, payload }) => {
      // "Marked" is the notebook's: some item above 0. A mark taken back to 0 may leave the
      // day unmarked, so the notebook is asked then.
      const marked =
        payload.value > 0 ||
        (await this.notebook().daysForFollower(payload.profile_id, payload.day, payload.day))[0]
          ?.marked === true;
      await this.summaries.marked(
        tenantId!,
        payload.profile_id,
        payload.day,
        payload.complete,
        marked,
      );
    });
    // A rejected link's marks are deleted from the notebook: so they are from the summaries.
    this.outbox.on(DaysForgottenNotice, 'supervision.daily-summary', async ({ payload }) => {
      await this.summaries.unmark(payload.profile_id, payload.days);
    });
    this.outbox.on(DayClosed, 'supervision.daily-summary', async ({ tenantId, payload }) => {
      await this.summaries.closed(tenantId!, payload.profile_id, payload.day, payload.complete);
    });
  }

  /**
   * The cohorts the caller may follow (all of them for the priest). A holder of
   * follow_servants, and the priest, also get the servants of each service (S-065).
   */
  async cohorts(accountId: string): Promise<CohortRow[]> {
    return this.access.run(accountId, 'cohorts.list', async (servant) => {
      const reach = this.access.reach(servant);
      const real = await this.repo.cohorts(reach.all ? 'all' : [...reach.cohortIds]);
      const priest = servant.grants.some((g) => g.scope === 'tenant');
      const leaderOf = (await this.repo.grantsOf(servant.profileId))
        .filter((g) => g.scope === 'cohort' && g.permissions.includes('follow_servants'))
        .flatMap((g) => (g.cohortId ? [g.cohortId] : []));
      const bases = priest
        ? (await this.repo.cohorts('all')).filter((c) => c.kind === 'service')
        : await this.repo.cohorts(leaderOf);
      return [...real, ...bases.map(servantsCohort)];
    });
  }

  /** Every member of the cohort the caller may follow, within his assignment's scope. */
  async cohortSummary(
    accountId: string,
    cohortId: string,
    now = new Date(),
  ): Promise<MemberSummary[]> {
    if (cohortId.startsWith(SERVANTS_PREFIX)) {
      return this.servantsSummary(accountId, cohortId.slice(SERVANTS_PREFIX.length), now);
    }
    return this.access.run(accountId, 'cohorts.summary', async (servant) => {
      const subtree = await this.access.cohortSubtree(servant, cohortId);
      const facts = (await this.identity.memberFacts(await this.repo.membersOf(subtree))).filter(
        (f) => f.active && f.personRef !== null,
      );
      const memberships = await this.repo.membershipsOf(facts.map((f) => f.profileId));
      const visible = facts.filter((f) =>
        mayFollow(
          servant.grants,
          {
            gender: f.gender,
            studyYear: f.studyYear,
            memberOf: memberships.get(f.profileId) ?? [],
            servesIn: [],
          },
          'view',
        ),
      );
      const result = await this.summarize(visible, now);
      await this.log.record(
        visible.map((m) => ({
          tenantId: servant.tenantId,
          profileId: m.profileId,
          readerProfileId: servant.profileId,
          readerAccountId: servant.accountId,
          what: 'cohort_summary',
          detail: cohortId,
        })),
      );
      return result;
    });
  }

  /**
   * Servants follow-up (S-065): the servants of a service (and the classes under it), for a
   * holder of follow_servants on it or the priest. Progress only, like any member.
   */
  private async servantsSummary(accountId: string, serviceId: string, now: Date) {
    return this.access.run(accountId, 'cohorts.servants-summary', async (servant) => {
      const subtree = await this.access.cohortSubtree(servant, serviceId, 'follow_servants');
      const ids = (await this.repo.servantsIn(subtree)).filter((id) => id !== servant.profileId);
      const facts = (await this.identity.memberFacts(ids)).filter(
        (f) => f.active && f.personRef !== null,
      );
      const serves = await this.repo.servesInMany(facts.map((f) => f.profileId));
      const visible = facts.filter((f) =>
        mayFollow(
          servant.grants,
          {
            gender: f.gender,
            studyYear: f.studyYear,
            memberOf: [],
            servesIn: serves.get(f.profileId) ?? [],
          },
          'view',
        ),
      );
      const result = await this.summarize(visible, now);
      await this.log.record(
        visible.map((m) => ({
          tenantId: servant.tenantId,
          profileId: m.profileId,
          readerProfileId: servant.profileId,
          readerAccountId: servant.accountId,
          what: 'cohort_summary',
          detail: `${SERVANTS_PREFIX}${serviceId}`,
        })),
      );
      return result;
    });
  }

  /**
   * Encouragement from the servant (S-064): to the members he names, or to all who need it.
   * Each one gets an inbox item and a push in the makhdoum app, signed with his name.
   * Unlinked people, and people outside his assignment, are skipped and reported.
   */
  async encourage(
    accountId: string,
    cohortId: string,
    input: { opId: string; personRefs: string[] | 'all_needing'; text: string | null },
    now = new Date(),
  ): Promise<EncourageResult> {
    return this.access.run(accountId, 'cohorts.encourage', async (servant) => {
      const subtree = await this.access.cohortSubtree(servant, cohortId);
      // The same op_id again (a retry after a lost answer): its first answer, nothing sent,
      // and nothing counted against the daily limit.
      const first = await this.encouragements.answerOf(servant.profileId, input.opId);
      if (first) return first as EncourageResult;
      this.limiter.consume(
        `encourage:${servant.profileId}`,
        this.config.rateLimits.encourage_per_servant_per_day,
        DAY_MS,
      );
      const facts = (await this.identity.memberFacts(await this.repo.membersOf(subtree))).filter(
        (f) => f.active && f.personRef !== null,
      );
      const memberships = await this.repo.membershipsOf(facts.map((f) => f.profileId));
      const visible = facts.filter((f) =>
        mayFollow(
          servant.grants,
          {
            gender: f.gender,
            studyYear: f.studyYear,
            memberOf: memberships.get(f.profileId) ?? [],
            servesIn: [],
          },
          'view',
        ),
      );
      const byRef = new Map(visible.map((f) => [f.personRef!, f]));
      const skipped: EncourageResult['skipped'] = [];
      let targets: typeof visible;
      if (input.personRefs === 'all_needing') {
        const summaries = await this.summarize(visible, now);
        const needing = new Set(
          summaries.filter((m) => m.needsEncouragement).map((m) => m.personRef),
        );
        targets = visible.filter((f) => needing.has(f.personRef!));
      } else {
        targets = [];
        for (const ref of [...new Set(input.personRefs)]) {
          const member = byRef.get(ref);
          if (!member) skipped.push({ personRef: ref, reason: 'outside_assignment' });
          else if (!member.linked) skipped.push({ personRef: ref, reason: 'not_linked' });
          else targets.push(member);
        }
      }
      const servantName =
        (await this.identity.profileNames([servant.profileId])).get(servant.profileId) ?? '';
      for (const t of targets) {
        await this.outbox.publish(EncouragementRequested, {
          profile_id: t.profileId,
          op_id: input.opId,
          text: input.text,
          servant_name: servantName,
        });
      }
      const result: EncourageResult = { sent: targets.map((t) => t.personRef!).sort(), skipped };
      await this.encouragements.record(servant.tenantId, servant.profileId, input.opId, result);
      return result;
    });
  }

  /** The cohorts these profiles are members of (system mode). */
  async cohortsOfProfiles(profileIds: string[]): Promise<string[]> {
    return this.repo.cohortsOf(profileIds);
  }

  /** Servants assigned (with view) to a cohort or a service above it; not the priest. */
  async servantsOf(cohortId: string): Promise<string[]> {
    const out = new Set<string>();
    for (const row of await this.repo.allGrants()) {
      if (row.scope !== 'cohort' || !row.cohortId || !row.permissions.includes('view')) continue;
      if ((await this.repo.subtree(row.cohortId)).includes(cohortId)) out.add(row.profileId);
    }
    return [...out];
  }

  /** For each servant with a class, how many of the members he follows need encouragement. */
  async encouragementCounts(now = new Date()): Promise<Map<string, number>> {
    const counts = await this.digestCounts(now);
    return new Map([...counts].map(([id, c]) => [id, c.encouragement]));
  }

  /**
   * The Sunday digest (S-061, design sections 8 and 13): for each servant with a class, how
   * many of the members he follows need encouragement, and how many are past 30 days
   * without communion or confession. System mode, one church.
   */
  async digestCounts(
    now = new Date(),
  ): Promise<Map<string, { encouragement: number; sacraments: number }>> {
    const today = cairoToday(now);
    const servants = new Set(
      (await this.repo.allGrants())
        .filter((r) => r.scope === 'cohort' && r.permissions.includes('view'))
        .map((r) => r.profileId),
    );
    const counts = new Map<string, { encouragement: number; sacraments: number }>();
    for (const profileId of servants) {
      const grants = (await this.access.grants(profileId)).filter((g) => g.scope === 'cohort');
      const cohorts = [...new Set(grants.flatMap((g) => [...g.cohortIds]))];
      const facts = (await this.identity.memberFacts(await this.repo.membersOf(cohorts))).filter(
        (f) => f.active && f.personRef !== null && f.profileId !== profileId,
      );
      const memberships = await this.repo.membershipsOf(facts.map((f) => f.profileId));
      const visible = facts.filter((f) =>
        mayFollow(
          grants,
          {
            gender: f.gender,
            studyYear: f.studyYear,
            memberOf: memberships.get(f.profileId) ?? [],
            servesIn: [],
          },
          'view',
        ),
      );
      const summaries = await this.summarize(visible, now);
      const ids = visible.map((f) => f.profileId);
      const [communions, confessions] = await Promise.all([
        this.notebook().lastCommunions(ids),
        this.notebook().lastConfessions(ids),
      ]);
      const past = ids.filter((id) =>
        pastSacramentPeriod(
          { communion: communions.get(id) ?? null, confession: confessions.get(id) ?? null },
          today,
        ),
      );
      counts.set(profileId, {
        encouragement: summaries.filter((m) => m.needsEncouragement).length,
        sacraments: past.length,
      });
    }
    return counts;
  }

  private async summarize(
    members: { profileId: string; personRef: string | null; linked: boolean }[],
    now: Date,
  ): Promise<MemberSummary[]> {
    const today = cairoToday(now);
    const ids = members.map((m) => m.profileId);
    const [days, progress, communions] = await Promise.all([
      this.summaries.since(ids, addDays(today, -6)),
      this.progress.summaries(ids, now),
      this.notebook().lastCommunions(ids),
    ]);
    return members
      .map((m) => {
        const history = days.get(m.profileId) ?? [];
        const p = progress.get(m.profileId)!;
        return {
          personRef: m.personRef!,
          linked: m.linked,
          markedToday: history.some((d) => d.day === today && d.marked),
          completeDays7d: completeDaysIn(history, today),
          streak: p.streak,
          level: p.level,
          part: p.part,
          needsEncouragement: needsEncouragement(
            { linked: m.linked, days: history, treeThirsty: p.tree.thirsty },
            today,
          ),
          treeThirstState: p.tree.thirst.state,
          lastCommunion: communions.get(m.profileId) ?? null,
        };
      })
      .sort((a, b) => a.personRef.localeCompare(b.personRef));
  }
}
