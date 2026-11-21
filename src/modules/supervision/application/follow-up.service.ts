import { Injectable, OnModuleInit } from '@nestjs/common';
import { PeopleService } from '../../identity';
import { DayClosed, ProgressService } from '../../progress';
import { defineEvent } from '../../../platform/outbox/event';
import { Outbox } from '../../../platform/outbox/outbox';
import { addDays, cairoToday, Day } from '../../../shared/day';
import { completeDaysIn, needsEncouragement } from '../domain/encouragement';
import { mayFollow } from '../domain/follow';
import { AccessLogRepository } from '../infra/access-log.repository';
import { DailySummaryRepository } from '../infra/daily-summary.repository';
import type { CohortRow } from '../domain/cohort';
import { SupervisionRepository } from '../infra/supervision.repository';
import { ServantAccess } from './servant-access';

/**
 * notebook's `day.marked` (notebook/events.ts). supervision cannot import notebook, so it
 * declares the fields it reads, under the same type.
 */
const DayMarkedNotice = defineEvent<
  'day.marked',
  { profile_id: string; day: string; complete: boolean }
>('day.marked');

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
    private readonly people: PeopleService,
    private readonly progress: ProgressService,
    private readonly outbox: Outbox,
    private readonly log: AccessLogRepository,
  ) {}

  onModuleInit(): void {
    this.outbox.on(DayMarkedNotice, 'supervision.daily-summary', async ({ tenantId, payload }) => {
      await this.summaries.marked(tenantId!, payload.profile_id, payload.day, payload.complete);
    });
    this.outbox.on(DayClosed, 'supervision.daily-summary', async ({ tenantId, payload }) => {
      await this.summaries.closed(tenantId!, payload.profile_id, payload.day, payload.complete);
    });
  }

  /** The cohorts the caller may follow (all of them for the priest). */
  async cohorts(accountId: string): Promise<CohortRow[]> {
    return this.access.run(accountId, 'cohorts.list', async (servant) => {
      const reach = this.access.reach(servant);
      return this.repo.cohorts(reach.all ? 'all' : [...reach.cohortIds]);
    });
  }

  /** Every member of the cohort the caller may follow, within his assignment's scope. */
  async cohortSummary(
    accountId: string,
    cohortId: string,
    now = new Date(),
  ): Promise<MemberSummary[]> {
    return this.access.run(accountId, 'cohorts.summary', async (servant) => {
      const subtree = await this.access.cohortSubtree(servant, cohortId);
      const facts = (await this.people.memberFacts(await this.repo.membersOf(subtree))).filter(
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
      const result = await this.summarize(visible, cairoToday(now));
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

  private async summarize(
    members: { profileId: string; personRef: string | null; linked: boolean }[],
    today: Day,
  ): Promise<MemberSummary[]> {
    const ids = members.map((m) => m.profileId);
    const [days, progress] = await Promise.all([
      this.summaries.since(ids, addDays(today, -6)),
      this.progress.summaries(ids, today),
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
        };
      })
      .sort((a, b) => a.personRef.localeCompare(b.personRef));
  }
}
