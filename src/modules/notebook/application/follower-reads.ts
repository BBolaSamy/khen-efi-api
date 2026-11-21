import { Injectable } from '@nestjs/common';
import type { FollowerDay, NotebookReader } from '../../../platform/ports/notebook-reader';
import { SacramentRepository } from '../infra/sacrament.repository';
import { NotebookService } from './notebook.service';

/** notebook's side of NOTEBOOK_READER: progress-shaped fields only, picked one by one. */
@Injectable()
export class FollowerReads implements NotebookReader {
  constructor(
    private readonly notebook: NotebookService,
    private readonly sacraments: SacramentRepository,
  ) {}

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
        tree: {
          stage: p.tree.stage,
          thirsty: p.tree.thirsty,
          fruits: p.tree.fruits,
          branches: p.tree.branches,
          dead: p.tree.dead,
          plantedOn: p.tree.plantedOn,
        },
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
