import { Injectable } from '@nestjs/common';
import { IdentityService } from '../../identity';
import { NotebookService } from '../../notebook';
import { ProgramsService } from '../../programs';
import { ProgressService } from '../../progress';
import { SupervisionService } from '../../supervision';
import { AdminWork } from '../../../platform/auth/admin-work';
import { CoreError } from '../../../platform/errors/core-error';
import { addDays, cairoDayStart, cairoToday, type Day } from '../../../platform/time/day';
import { decodeCursor, encodeCursor } from '../domain/cursor';
import { daysOf, fillDays, parseRange } from '../domain/range';
import { summarize, TrafficSummary } from '../domain/traffic';
import { TrafficCounter } from './traffic-counter';

export interface PersonItem {
  profile_id: string;
  person_ref: string | null;
  name: string;
  stage: string | null;
  cohorts: string[];
  linked: boolean;
  accounts: number;
  created_at: string;
  linked_at: string | null;
  last_active_day: string | null;
}

export interface PeoplePage {
  items: PersonItem[];
  total: number;
  next_cursor: string | null;
}

export const PEOPLE_PAGE = 50;

export interface Stats {
  from: Day;
  to: Day;
  today: Day;
  totals: { accounts: number; profiles: number; linked_profiles: number; cohorts: number };
  active_profiles: { day: number; week: number; month: number };
  active_accounts: { day: number; week: number; month: number };
  profiles_per_stage: { stage: string | null; profiles: number }[];
  days: {
    day: Day;
    active_profiles: number;
    sign_ins: number;
    new_accounts: number;
    new_profiles: number;
    marks: number;
    complete_days: number;
    joins: number;
    link_requests: number;
    medals: number;
  }[];
}

/**
 * The dashboard's read-only numbers (S-101): each module counts its own tables, this
 * service puts the counts side by side. Aggregates only, never a person; for the admin's
 * church, in system mode.
 */
@Injectable()
export class InsightsService {
  constructor(
    private readonly admin: AdminWork,
    private readonly identity: IdentityService,
    private readonly programs: ProgramsService,
    private readonly notebook: NotebookService,
    private readonly progress: ProgressService,
    private readonly supervision: SupervisionService,
    private readonly counter: TrafficCounter,
  ) {}

  /** Every church on the server, for the dashboard's picker (S-106). */
  churches(accountId: string) {
    return this.admin.churches(accountId);
  }

  /**
   * The API's traffic for the dashboard (S-104): the server's counts per day, app and route.
   * Admins only; nothing in it belongs to a church or a person.
   */
  async traffic(
    accountId: string,
    query: { from?: string; to?: string },
    now = new Date(),
  ): Promise<TrafficSummary & { from: Day; to: Day }> {
    const { from, to } = this.range(query, now);
    const rows = await this.admin.runGlobal(accountId, () => this.counter.read(from, to));
    return { from, to, ...summarize(rows, daysOf(from, to)) };
  }

  private range(query: { from?: string; to?: string }, now: Date): { from: Day; to: Day } {
    const range = parseRange(query.from, query.to, cairoToday(now));
    if (!range.ok)
      throw new CoreError('validation_failed', `${range.field} ${range.problem}`, {
        fields: [{ field: range.field, problems: [range.problem] }],
      });
    return { from: range.from, to: range.to };
  }

  async stats(
    accountId: string,
    query: { from?: string; to?: string; church?: string },
    now = new Date(),
  ): Promise<Stats> {
    const today = cairoToday(now);
    const { from, to } = this.range(query, now);
    // "Today", "the last 7 days" and "the last 30 days" end now, whatever the range.
    const since = {
      day: cairoDayStart(today),
      week: cairoDayStart(addDays(today, -6)),
      month: cairoDayStart(addDays(today, -29)),
    };
    return this.admin.run(
      accountId,
      'admin.stats',
      async (tenantId) => {
        const people = await this.identity.adminCounts(tenantId, from, to, since);
        const notebook = await this.notebook.adminCounts(tenantId, from, to, since);
        const medals = await this.progress.medalsPerDay(tenantId, from, to);
        const stages = await this.programs.profilesPerStage(tenantId);
        const cohorts = await this.supervision.activeCohortCount(tenantId);
        const staged = stages.reduce((n, s) => n + s.profiles, 0);
        return {
          from,
          to,
          today,
          totals: {
            accounts: people.totals.accounts,
            profiles: people.totals.profiles,
            linked_profiles: people.totals.linkedProfiles,
            cohorts,
          },
          active_profiles: notebook.activeProfiles,
          active_accounts: people.activeAccounts,
          profiles_per_stage: [
            ...stages,
            ...(people.totals.profiles > staged
              ? [{ stage: null, profiles: people.totals.profiles - staged }]
              : []),
          ],
          days: fillDays(from, to, {
            active_profiles: notebook.perDay.activeProfiles,
            sign_ins: people.perDay.signIns,
            new_accounts: people.perDay.newAccounts,
            new_profiles: people.perDay.newProfiles,
            marks: notebook.perDay.marks,
            complete_days: notebook.perDay.completeDays,
            joins: people.perDay.joins,
            link_requests: people.perDay.linkRequests,
            medals,
          }),
        };
      },
      query.church,
    );
  }

  /**
   * The church's people for the dashboard (S-102): the name Church Admin holds, the stage,
   * the classes, whether an account opens the profile, and the last day it marked. Never a
   * birth date, a number or the notebook itself. Each person shown is written to access_log
   * as read by the system admin, who has no profile (design section 9, S-106).
   */
  async people(
    accountId: string,
    query: {
      q?: string;
      stage?: string;
      linked?: 'yes' | 'no';
      cursor?: string;
      limit?: number;
      church?: string;
    },
  ): Promise<PeoplePage> {
    const after = query.cursor ? decodeCursor(query.cursor) : undefined;
    if (after === null)
      throw new CoreError('validation_failed', 'cursor is not one this list gave', {
        fields: [{ field: 'cursor', problems: ['is not one this list gave'] }],
      });
    const limit = query.limit ?? PEOPLE_PAGE;
    return this.admin.run(
      accountId,
      'admin.people',
      async (tenantId) => {
        const onlyIds = query.stage
          ? await this.programs.profileIdsInStage(tenantId, query.stage)
          : null;
        const page = await this.identity.adminPeople(tenantId, {
          q: query.q?.trim() || undefined,
          linked: query.linked === undefined ? undefined : query.linked === 'yes',
          onlyIds,
          after,
          limit: limit + 1,
        });
        const rows = page.rows.slice(0, limit);
        const ids = rows.map((r) => r.profileId);
        const stages = await this.programs.stagesOf(ids);
        const cohorts = await this.supervision.cohortNamesOf(ids);
        const lastMarks = await this.notebook.lastMarkDays(ids);
        await this.supervision.logAdminReads(
          { tenantId, profileId: null, accountId },
          ids,
          'admin_people',
        );
        const last = rows[rows.length - 1];
        return {
          items: rows.map((r) => ({
            profile_id: r.profileId,
            person_ref: r.personRef,
            name: r.name,
            stage: stages.get(r.profileId) ?? null,
            cohorts: cohorts.get(r.profileId) ?? [],
            linked: r.accounts > 0,
            accounts: r.accounts,
            created_at: r.createdAt.toISOString(),
            linked_at: r.linkedAt?.toISOString() ?? null,
            last_active_day: lastMarks.get(r.profileId) ?? null,
          })),
          total: page.total,
          next_cursor:
            page.rows.length > limit && last
              ? encodeCursor({ name: last.name, profileId: last.profileId })
              : null,
        };
      },
      query.church,
    );
  }
}
