import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { IdentityService } from '../../identity';
import { LevelChange, MedalView, ProgressService } from '../../progress';
import { CoreError } from '../../../platform/errors/core-error';
import { FEATURE_GATE, FeatureGate } from '../../../platform/ports/feature-gate';
import {
  FollowerDay,
  NOTEBOOK_READER,
  NotebookReader,
} from '../../../platform/ports/notebook-reader';
import {
  FollowerRule,
  NOTEBOOK_RULES,
  NotebookRules,
} from '../../../platform/ports/notebook-rules';
import { addDays, cairoToday, dateToDay } from '../../../platform/time/day';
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
  tree: { stage: number; thirsty: boolean; thirstState: string; thirstLevel: number } | null;
  completeDays7d: number | null;
  completeDays30d: number | null;
  medals: number | null;
  lastConfession: string | null;
  lastCommunion: string | null;
  needsEncouragement: boolean | null;
  /** Optional ways to reach the person (owner, 27 November 2026); null when not linked. */
  contact: {
    birthDate: string | null;
    phone: string | null;
    fatherPhone: string | null;
    motherPhone: string | null;
  } | null;
}

/** The rule as the Rule screen shows it: who set it, by name. */
export interface RuleForFollower extends Omit<FollowerRule, 'upcoming'> {
  setByName: string | null;
  upcoming: (NonNullable<FollowerRule['upcoming']> & { setByName: string | null }) | null;
}

/**
 * A makhdoum's notebook, for a follower (S-057): his summary and his days, read-only. No
 * route here writes anything on someone else's notebook.
 */
@Injectable()
export class PeopleFollowService {
  private reader?: NotebookReader;
  private gate?: FeatureGate | null;
  private rules?: NotebookRules;

  constructor(
    private readonly access: ServantAccess,
    private readonly repo: SupervisionRepository,
    private readonly summaries: DailySummaryRepository,
    private readonly identity: IdentityService,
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
      const [days, progress, sacraments, card] = await Promise.all([
        this.summaries.since([profileId], addDays(today, -29)),
        this.progress.summaries([profileId], now),
        this.notebook().lastSacraments(profileId),
        this.identity.contactOf(profileId),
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
        tree: {
          stage: p.tree.stage,
          thirsty: p.tree.thirsty,
          thirstState: p.tree.thirst.state,
          thirstLevel: p.tree.thirst.level,
        },
        completeDays7d: completeDaysIn(history, today),
        completeDays30d: history.filter((d) => d.complete).length,
        medals: p.medals,
        lastConfession: sacraments.confession,
        lastCommunion: sacraments.communion,
        needsEncouragement: needsEncouragement(
          { linked: true, days: history, treeThirsty: p.tree.thirsty },
          today,
        ),
        contact: card && {
          birthDate: card.birthDate ? dateToDay(card.birthDate) : null,
          phone: card.phone,
          fatherPhone: card.fatherPhone,
          motherPhone: card.motherPhone,
        },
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

  /** Complete, marked or neither for every day of a range («آخر ٧ أيام»). Logged. */
  async days(accountId: string, personRef: string, from: string, to: string) {
    return this.access.run(accountId, 'people.days', async (servant) => {
      const { profileId } = await this.target(servant, personRef, 'view');
      const result = await this.notebook().daysForFollower(profileId, from, to);
      await this.logRead(servant, profileId, 'days', `${from}..${to}`);
      return result;
    });
  }

  /** The person's medals: earned with their date, locked with progress («أوسمة يوسف»). Logged. */
  async medals(accountId: string, personRef: string): Promise<MedalView[]> {
    return this.access.run(accountId, 'people.medals', async (servant) => {
      const { profileId } = await this.target(servant, personRef, 'view');
      const result = await this.progress.medalsOf(profileId);
      await this.logRead(servant, profileId, 'medals');
      return result;
    });
  }

  /** The rule in force, who set it, and the items the stage offers (S-062). Needs view. */
  async rule(accountId: string, personRef: string, now = new Date()): Promise<RuleForFollower> {
    return this.access.run(accountId, 'people.rule', async (servant) => {
      const { profileId } = await this.target(servant, personRef, 'view');
      const rule = await this.notebookRules().ruleForFollower(profileId, now);
      await this.logRead(servant, profileId, 'rule');
      return this.withName(rule);
    });
  }

  /**
   * A new rule version from a date (today or later), set by a follower with set_rule; the
   * owner is notified and the change is written to access_log (S-062).
   */
  async setRule(
    accountId: string,
    personRef: string,
    input: { opId: string; effectiveDate: string; weekdays: { key: string; target: number }[][] },
    now = new Date(),
  ): Promise<RuleForFollower> {
    return this.access.run(accountId, 'people.set-rule', async (servant) => {
      const { profileId } = await this.target(servant, personRef, 'set_rule');
      const rule = await this.notebookRules().setRuleByFollower({
        tenantId: servant.tenantId,
        profileId,
        opId: input.opId,
        effectiveDate: input.effectiveDate,
        weekdays: input.weekdays,
        setByAccountId: accountId,
        now,
      });
      await this.logRead(servant, profileId, 'rule_change', input.effectiveDate);
      return this.withName(rule);
    });
  }

  /** The level and part by hand (S-063): needs set_rule; logged; the owner is notified. */
  async setLevel(
    accountId: string,
    personRef: string,
    input: { opId: string; level: number; part: number },
    now = new Date(),
  ): Promise<LevelChange> {
    return this.access.run(accountId, 'people.set-level', async (servant) => {
      const { profileId } = await this.target(servant, personRef, 'set_rule');
      const change = await this.progress.setLevelByHand({
        tenantId: servant.tenantId,
        profileId,
        opId: input.opId,
        level: input.level,
        part: input.part,
        now,
      });
      await this.logRead(servant, profileId, 'level_change', `${input.level}.${input.part}`);
      return change;
    });
  }

  private async withName(rule: FollowerRule): Promise<RuleForFollower> {
    const ids = [rule.setByAccountId, rule.upcoming?.setByAccountId].filter(
      (id): id is string => !!id,
    );
    const names =
      ids.length > 0 ? await this.identity.accountNames(ids) : new Map<string, string>();
    const nameOf = (id: string | null) => (id ? (names.get(id) ?? null) : null);
    return {
      ...rule,
      setByName: nameOf(rule.setByAccountId),
      upcoming: rule.upcoming
        ? { ...rule.upcoming, setByName: nameOf(rule.upcoming.setByAccountId) }
        : null,
    };
  }

  private notebookRules(): NotebookRules {
    this.rules ??= this.moduleRef.get<NotebookRules>(NOTEBOOK_RULES, { strict: false });
    return this.rules;
  }

  /** The person's profile, if the servant may do `action` on it: 404 or 403 otherwise. */
  async target(servant: Servant, personRef: string, action: Action) {
    const profileId = await this.identity.profileIdOf(servant.tenantId, personRef);
    const [facts] = profileId ? await this.identity.memberFacts([profileId]) : [];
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
    // A notebook that is off for him is shown to his servants neither (design section 10).
    const gate = this.featureGate();
    if (gate && !(await gate.isOn({ profileId, tenantId: servant.tenantId }, 'notebook'))) {
      throw new CoreError('feature_disabled', 'The notebook is off for this person');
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

  private featureGate(): FeatureGate | null {
    if (this.gate === undefined) {
      try {
        this.gate = this.moduleRef.get<FeatureGate>(FEATURE_GATE, { strict: false });
      } catch {
        this.gate = null;
      }
    }
    return this.gate;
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
    contact: null,
  };
}
