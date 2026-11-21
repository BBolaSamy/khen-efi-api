import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { PeopleService } from '../../identity';
import { ProgressService } from '../../progress';
import { CoreError } from '../../../platform/errors/core-error';
import {
  FollowerDay,
  NOTEBOOK_READER,
  NotebookReader,
} from '../../../platform/ports/notebook-reader';
import { addDays, cairoToday } from '../../../shared/day';
import { completeDaysIn, needsEncouragement, SummaryDay } from '../domain/encouragement';
import { Action, mayFollow } from '../domain/follow';
import { AccessLogRepository } from '../infra/access-log.repository';
import { DailySummaryRepository } from '../infra/daily-summary.repository';
import { SupervisionRepository } from '../infra/supervision.repository';
import { Servant, ServantAccess } from './servant-access';

/** The makhdoum summary of design section 11: progress only. Null fields: not linked yet. */
export interface PersonSummary {
  personRef: string;
  linked: boolean;
  stage: string | null;
  level: number | null;
  part: number | null;
  streak: number | null;
  longestStreak: number | null;
  tree: { stage: number; thirsty: boolean } | null;
  completeDays7d: number | null;
  completeDays30d: number | null;
  medals: number | null;
  lastConfession: string | null;
  lastCommunion: string | null;
  needsEncouragement: boolean | null;
}

/**
 * A makhdoum's notebook, for a follower (S-057): his summary and his days, read-only. No
 * route here writes anything on someone else's notebook.
 */
@Injectable()
export class PeopleFollowService {
  private reader?: NotebookReader;

  constructor(
    private readonly access: ServantAccess,
    private readonly repo: SupervisionRepository,
    private readonly summaries: DailySummaryRepository,
    private readonly people: PeopleService,
    private readonly progress: ProgressService,
    private readonly moduleRef: ModuleRef,
    private readonly log: AccessLogRepository,
  ) {}

  async summary(accountId: string, personRef: string, now = new Date()): Promise<PersonSummary> {
    return this.access.run(accountId, 'people.summary', async (servant) => {
      const { profileId, linked } = await this.target(servant, personRef, 'view');
      await this.logRead(servant, profileId, 'summary');
      if (!linked) return unlinked(personRef);
      const today = cairoToday(now);
      const [days, progress, sacraments] = await Promise.all([
        this.summaries.since([profileId], addDays(today, -29)),
        this.progress.summaries([profileId], today),
        this.notebook().lastSacraments(profileId),
      ]);
      const history: SummaryDay[] = days.get(profileId) ?? [];
      const p = progress.get(profileId)!;
      return {
        personRef,
        linked: true,
        stage: p.stage,
        level: p.level,
        part: p.part,
        streak: p.streak,
        longestStreak: p.longestStreak,
        tree: { stage: p.tree.stage, thirsty: p.tree.thirsty },
        completeDays7d: completeDaysIn(history, today),
        completeDays30d: history.filter((d) => d.complete).length,
        medals: p.medals,
        lastConfession: sacraments.confession,
        lastCommunion: sacraments.communion,
        needsEncouragement: needsEncouragement(
          { linked: true, days: history, treeThirsty: p.tree.thirsty },
          today,
        ),
      };
    });
  }

  /** One day, read-only: a servant never marks on behalf of a makhdoum. */
  async day(
    accountId: string,
    personRef: string,
    day: string,
    now = new Date(),
  ): Promise<FollowerDay> {
    return this.access.run(accountId, 'people.day', async (servant) => {
      const { profileId } = await this.target(servant, personRef, 'view');
      const result = await this.notebook().dayForFollower(profileId, day, now);
      await this.logRead(servant, profileId, 'day', day);
      return result;
    });
  }

  /** The person's profile, if the servant may do `action` on it: 404 or 403 otherwise. */
  async target(servant: Servant, personRef: string, action: Action) {
    const profileId = await this.people.profileIdOf(servant.tenantId, personRef);
    const [facts] = profileId ? await this.people.memberFacts([profileId]) : [];
    if (!profileId || !facts?.active) throw new CoreError('person_not_synced');
    const allowed = mayFollow(
      servant.grants,
      {
        gender: facts.gender,
        studyYear: facts.studyYear,
        memberOf: (await this.repo.membershipsOf([profileId])).get(profileId) ?? [],
        servesIn: await this.repo.servesIn(profileId),
      },
      action,
    );
    if (!allowed || profileId === servant.profileId) {
      throw new CoreError('forbidden', 'This person is outside your assignments');
    }
    return { profileId, linked: facts.linked };
  }

  /** Every read of another person's data, in the same transaction (design section 9). */
  logRead(servant: Servant, profileId: string, what: string, detail?: string): Promise<void> {
    return this.log.record([
      {
        tenantId: servant.tenantId,
        profileId,
        readerProfileId: servant.profileId,
        readerAccountId: servant.accountId,
        what,
        detail,
      },
    ]);
  }

  private notebook(): NotebookReader {
    this.reader ??= this.moduleRef.get<NotebookReader>(NOTEBOOK_READER, { strict: false });
    return this.reader;
  }
}

function unlinked(personRef: string): PersonSummary {
  return {
    personRef,
    linked: false,
    stage: null,
    level: null,
    part: null,
    streak: null,
    longestStreak: null,
    tree: null,
    completeDays7d: null,
    completeDays30d: null,
    medals: null,
    lastConfession: null,
    lastCommunion: null,
    needsEncouragement: null,
  };
}
