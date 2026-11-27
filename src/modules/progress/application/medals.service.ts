import { Injectable, OnModuleInit } from '@nestjs/common';
import { DeliveredEvent } from '../../../platform/outbox/event';
import { Outbox } from '../../../platform/outbox/outbox';
import { Day } from '../../../platform/time/day';
import { ProgramsService } from '../../programs';
import {
  MedalCondition,
  MedalDefinition,
  MedalFacts,
  newlyEarned,
  progressToward,
} from '../domain/medals';
import { DayClosed, DayMarkedNotice, MedalAwarded } from '../events';
import { MedalRepository } from '../infra/medal.repository';
import { ProgressRepository } from '../infra/progress.repository';

export interface MedalView {
  key: string;
  category: string;
  grade: MedalDefinition['grade'];
  awardedOn: Day | null;
  condition: MedalCondition;
  /** Locked medals: how far the profile is ("47 of 60"). */
  progress: { value: number; goal: number } | null;
}

/**
 * Medals are judged after the commit, in outbox handlers for day.marked and day.closed,
 * never in the request. A medal is given once and never taken back.
 */
@Injectable()
export class MedalsService implements OnModuleInit {
  constructor(
    private readonly medals: MedalRepository,
    private readonly progress: ProgressRepository,
    private readonly programs: ProgramsService,
    private readonly outbox: Outbox,
  ) {}

  onModuleInit(): void {
    const judge = async (event: DeliveredEvent<{ profile_id: string; day: string }>) => {
      await this.judge(event.tenantId, event.payload.profile_id, event.payload.day);
    };
    this.outbox.on(DayMarkedNotice, 'progress.medals', judge);
    this.outbox.on(DayClosed, 'progress.medals', judge);
  }

  /** Awards every medal the profile has now reached. Safe to run again. */
  async judge(tenantId: string | null, profileId: string, day: Day): Promise<string[]> {
    if (!tenantId) return [];
    const facts = await this.factsOf(profileId);
    const held = new Set((await this.medals.awards(profileId)).map((a) => a.key));
    const awarded: string[] = [];
    for (const medal of newlyEarned(await this.medals.definitions(), held, facts)) {
      if (await this.medals.award(tenantId, profileId, medal.key, day)) {
        await this.outbox.publish(MedalAwarded, {
          profile_id: profileId,
          medal_key: medal.key,
          awarded_on: day,
        });
        awarded.push(medal.key);
      }
    }
    return awarded;
  }

  /** Every medal: earned ones with their date, locked ones with their condition and progress. */
  async list(profileId: string): Promise<MedalView[]> {
    const awards = new Map((await this.medals.awards(profileId)).map((a) => [a.key, a.awardedOn]));
    const facts = await this.factsOf(profileId);
    return (await this.medals.definitions()).map((d) => {
      const awardedOn = awards.get(d.key) ?? null;
      return {
        key: d.key,
        category: d.category,
        grade: d.grade,
        awardedOn,
        condition: d.condition,
        progress: awardedOn === null ? progressToward(d.condition, facts) : null,
      };
    });
  }

  /** What the profile has reached, for judging and for progress toward locked medals. */
  private async factsOf(profileId: string): Promise<MedalFacts> {
    const state = await this.progress.find(profileId);
    const enrollment = await this.programs.currentEnrollment(profileId);
    return {
      longestStreak: state.streak.longest,
      completeDays: state.streak.completeDays,
      treeStage: state.tree.stage,
      fruits: state.tree.fruits,
      level: enrollment.level,
    };
  }
}
