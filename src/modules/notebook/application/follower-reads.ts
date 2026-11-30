import { Injectable } from '@nestjs/common';
import type {
  DayPoints,
  FollowerDay,
  NotebookReader,
} from '../../../platform/ports/notebook-reader';
import type { FollowerRule, NotebookRules } from '../../../platform/ports/notebook-rules';
import { POINT_DEFAULTS, ProgramsService } from '../../programs';
import type { RuleView } from './notebook.service';
import { SacramentRepository } from '../infra/sacrament.repository';
import { NotebookService } from './notebook.service';

/**
 * notebook's side of NOTEBOOK_READER and NOTEBOOK_RULES: progress-shaped fields only, picked
 * one by one, and the rule a follower may set.
 */
@Injectable()
export class FollowerReads implements NotebookReader, NotebookRules {
  constructor(
    private readonly notebook: NotebookService,
    private readonly sacraments: SacramentRepository,
    private readonly programs: ProgramsService,
  ) {}

  async ruleForFollower(profileId: string, now: Date): Promise<FollowerRule> {
    return this.followerRule(profileId, await this.notebook.readRule(profileId, now));
  }

  async setRuleByFollower(input: Parameters<NotebookRules['setRuleByFollower']>[0]) {
    if (await this.notebook.ruleOpIdUsed(input.profileId, input.opId)) {
      return this.ruleForFollower(input.profileId, input.now);
    }
    const view = await this.notebook.setRule({
      tenantId: input.tenantId,
      profileId: input.profileId,
      effectiveDate: input.effectiveDate,
      weekdays: input.weekdays,
      setByAccountId: input.setByAccountId,
      opId: input.opId,
      now: input.now,
    });
    await this.programs.requestNotification({
      profileId: input.profileId,
      kind: 'rule_changed',
      template: 'rule_changed',
      data: { effective_date: input.effectiveDate },
      dedupeKey: `rule_changed:${input.opId}`,
    });
    return this.followerRule(input.profileId, view);
  }

  private async followerRule(profileId: string, view: RuleView): Promise<FollowerRule> {
    const pick = (i: { key: string; type: 'check' | 'count'; target: number; core: boolean }) => ({
      key: i.key,
      type: i.type,
      target: i.target,
      core: i.core,
    });
    return {
      source: view.source,
      setByAccountId: view.setBy.accountId,
      effectiveDate: view.effectiveDate,
      weekdays: view.weekdays.map((w) => ({ weekday: w.weekday, items: w.items.map(pick) })),
      offered: (await this.notebook.offeredItems(profileId)).map(pick),
      upcoming: view.upcoming
        ? {
            source: view.upcoming.source,
            setByAccountId: view.upcoming.setBy.accountId,
            effectiveDate: view.upcoming.effectiveDate,
            weekdays: view.upcoming.weekdays.map((w) => ({
              weekday: w.weekday,
              items: w.items.map(pick),
            })),
          }
        : null,
    };
  }

  daysForFollower(profileId: string, from: string, to: string) {
    return this.notebook.dayStatuses(profileId, from, to);
  }

  async pointsBetween(
    profileIds: string[],
    from: string,
    to: string,
  ): Promise<Map<string, DayPoints>> {
    const [counts, values] = await Promise.all([
      this.notebook.pointsBetween(profileIds, from, to),
      this.programs.pointValuesOf(profileIds),
    ]);
    return new Map(
      profileIds.map((id) => [
        id,
        {
          itemsDone: counts.get(id)?.itemsDone ?? 0,
          completeDays: counts.get(id)?.completeDays ?? 0,
          values: values.get(id) ?? POINT_DEFAULTS,
        },
      ]),
    );
  }

  lastCommunions(profileIds: string[]): Promise<Map<string, string>> {
    return this.sacraments.latestMany(profileIds, 'communion');
  }

  lastConfessions(profileIds: string[]): Promise<Map<string, string>> {
    return this.sacraments.latestMany(profileIds, 'confession');
  }

  async dayForFollower(profileId: string, day: string, now: Date): Promise<FollowerDay> {
    const view = await this.notebook.readDay(profileId, day, now);
    const p = view.progress;
    return {
      day: view.day,
      items: view.items.map((i) => ({
        key: i.key,
        type: i.type,
        target: i.target,
        value: i.value,
        core: i.core,
      })),
      complete: view.complete,
      progress: {
        streak: p.streak,
        longestStreak: p.longestStreak,
        level: p.level,
        part: p.part,
        completeDays: p.completeDays,
        daysNeeded: p.daysNeeded,
        tree: { ...p.tree },
      },
    };
  }

  async lastSacraments(profileId: string) {
    const dates = await this.sacraments.dates(profileId);
    const latest = (kind: string) =>
      dates
        .filter((d) => d.kind === kind)
        .reduce<string | null>((a, d) => (a && a > d.date ? a : d.date), null);
    return { confession: latest('confession'), communion: latest('communion') };
  }
}
