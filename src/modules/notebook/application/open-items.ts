import { Injectable } from '@nestjs/common';
import type { OpenItem, OpenItemsSource } from '../../../platform/ports/item-reminders';
import { ProgramsService } from '../../programs';
import { openItems } from '../domain/day';
import { churchDayItems } from '../domain/church-day';
import { itemsForDay, ruleVersionFor } from '../domain/rule';
import { DayLogRepository } from '../infra/day-log.repository';
import { RuleVersionRepository } from '../infra/rule-version.repository';

/**
 * OPEN_ITEMS (design section 13): for a page of profiles, the items of today's rule (the
 * personal rule in force, else the stage's) still below their target, with the stage's
 * default reminder time. A fixed number of queries per page, whatever its size.
 */
@Injectable()
export class OpenItems implements OpenItemsSource {
  constructor(
    private readonly programs: ProgramsService,
    private readonly rules: RuleVersionRepository,
    private readonly days: DayLogRepository,
  ) {}

  async openItems(
    day: string,
    after: string | null,
    limit: number,
  ): Promise<{ profileId: string; items: OpenItem[] }[]> {
    const profileIds = await this.programs.enrolledProfileIds(after, limit);
    if (profileIds.length === 0) return [];
    const [enrollments, rules, marks] = await Promise.all([
      this.programs.currentMany(profileIds),
      this.rules.listMany(profileIds),
      this.days.marksOn(profileIds, day),
    ]);
    const page: { profileId: string; items: OpenItem[] }[] = [];
    for (const profileId of profileIds) {
      const enrollment = enrollments.get(profileId);
      if (!enrollment) {
        page.push({ profileId, items: [] });
        continue;
      }
      const program = (await this.programs.versionById(enrollment.programVersionId)).definition;
      const personal = ruleVersionFor(day, rules.get(profileId) ?? []);
      const rule = churchDayItems(day, itemsForDay(day, program.items, personal?.weekdays ?? null));
      const times = new Map(program.items.map((i) => [i.key, i.reminder_time ?? null]));
      page.push({
        profileId,
        items: openItems(rule, marks.get(profileId) ?? {}).map((i) => ({
          key: i.key,
          defaultTime: times.get(i.key) ?? null,
        })),
      });
    }
    return page;
  }
}
