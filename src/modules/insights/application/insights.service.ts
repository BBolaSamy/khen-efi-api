import { Injectable } from '@nestjs/common';
import { IdentityService } from '../../identity';
import { NotebookService } from '../../notebook';
import { ProgramsService } from '../../programs';
import { ProgressService } from '../../progress';
import { SupervisionService } from '../../supervision';
import { AdminWork } from '../../../platform/auth/admin-work';
import { CoreError } from '../../../platform/errors/core-error';
import { addDays, cairoDayStart, cairoToday, type Day } from '../../../platform/time/day';
import { fillDays, parseRange } from '../domain/range';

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
  ) {}

  async stats(
    accountId: string,
    query: { from?: string; to?: string },
    now = new Date(),
  ): Promise<Stats> {
    const today = cairoToday(now);
    const range = parseRange(query.from, query.to, today);
    if (!range.ok)
      throw new CoreError('validation_failed', `${range.field} ${range.problem}`, {
        fields: [{ field: range.field, problems: [range.problem] }],
      });
    const { from, to } = range;
    // "Today", "the last 7 days" and "the last 30 days" end now, whatever the range.
    const since = {
      day: cairoDayStart(today),
      week: cairoDayStart(addDays(today, -6)),
      month: cairoDayStart(addDays(today, -29)),
    };
    return this.admin.run(accountId, 'admin.stats', async (tenantId) => {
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
    });
  }
}
