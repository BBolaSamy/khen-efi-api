import { Injectable } from '@nestjs/common';
import { CoreError } from '../../../platform/errors/core-error';
import { Outbox } from '../../../platform/outbox/outbox';
import { cairoToday, Day } from '../../../platform/time/day';
import { lastDate, SacramentKind, sacramentDateProblem } from '../domain/sacraments';
import { SacramentRecorded } from '../events';
import { SacramentRepository } from '../infra/sacrament.repository';

export interface SacramentView {
  kind: SacramentKind;
  date: Day;
  source: 'self' | 'church_admin';
  lastConfession: Day | null;
  lastCommunion: Day | null;
}

/**
 * Confession and communion dates. They never touch the complete day, the streak or the
 * tree: this service does not call progress at all.
 */
@Injectable()
export class SacramentsService {
  constructor(
    private readonly sacraments: SacramentRepository,
    private readonly outbox: Outbox,
  ) {}

  async record(
    profileId: string,
    tenantId: string,
    input: { opId: string; kind: SacramentKind; date: string },
    now = new Date(),
  ): Promise<SacramentView> {
    if (!(await this.sacraments.opIdUsed(profileId, input.opId))) {
      const problem = sacramentDateProblem(input.kind, input.date, cairoToday(now));
      if (problem) {
        throw new CoreError('validation_failed', problem, {
          fields: [{ field: 'date', problems: [problem] }],
        });
      }
      const added = await this.sacraments.add({
        tenantId,
        profileId,
        kind: input.kind,
        date: input.date,
        source: 'self',
        opId: input.opId,
      });
      if (added) {
        await this.outbox.publish(SacramentRecorded, {
          profile_id: profileId,
          kind: input.kind,
          date: input.date,
          source: 'self',
        });
      }
    }
    const dates = await this.sacraments.dates(profileId);
    return {
      kind: input.kind,
      date: input.date,
      source: 'self',
      lastConfession: lastDate(dates, 'confession'),
      lastCommunion: lastDate(dates, 'communion'),
    };
  }

  /**
   * Dates recorded in Church Admin (S-060): kept with the source `church_admin`, a date
   * already held for that kind is ignored. Never sent back to Church Admin. System mode.
   */
  async recordFromChurchAdmin(
    tenantId: string,
    profileId: string,
    dates: { kind: SacramentKind; date: string }[],
  ): Promise<number> {
    let added = 0;
    for (const d of dates) {
      const isNew = await this.sacraments.add({
        tenantId,
        profileId,
        kind: d.kind,
        date: d.date,
        source: 'church_admin',
        opId: null,
      });
      if (!isNew) continue;
      added += 1;
      await this.outbox.publish(SacramentRecorded, {
        profile_id: profileId,
        kind: d.kind,
        date: d.date,
        source: 'church_admin',
      });
    }
    return added;
  }
}
