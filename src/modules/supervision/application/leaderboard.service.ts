import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { SystemWork } from '../../../platform/database/system-work';
import { CoreError } from '../../../platform/errors/core-error';
import { FEATURE_GATE, FeatureGate } from '../../../platform/ports/feature-gate';
import { LIBRARY_READER, LibraryReader } from '../../../platform/ports/library-reader';
import { NOTEBOOK_READER, NotebookReader } from '../../../platform/ports/notebook-reader';
import { cairoDayStart, cairoToday, Day } from '../../../platform/time/day';
import { IdentityService } from '../../identity';
import {
  BoardPeriod,
  boardName,
  dayAfter,
  periodRange,
  PointValues,
  rank,
  score,
  ScoredParts,
} from '../domain/leaderboard';
import { AccessLogRepository } from '../infra/access-log.repository';
import { SupervisionRepository } from '../infra/supervision.repository';
import { ServantAccess } from './servant-access';

export interface BoardRow {
  profileId: string;
  personRef: string | null;
  name: string;
  rank: number;
  points: number;
  parts: ScoredParts;
  me: boolean;
}

export interface Board {
  studyYear: number | null;
  period: BoardPeriod;
  from: Day;
  to: Day;
  /** What each thing is worth (the asker's program version, or the first row's). */
  rules: PointValues | null;
  rows: BoardRow[];
}

/**
 * «النقط والترتيب» (S-086, owner 30 November 2026): one board per school year of the church,
 * for the people who use the app; servants and the priest are not on it. A makhdoum sees his
 * year's board; a servant sees the boards of the years of the people he follows. Points come
 * from the notebook (each item reached, each complete day) and the library (finished books);
 * attendance is not counted yet.
 */
@Injectable()
export class LeaderboardService {
  constructor(
    private readonly system: SystemWork,
    private readonly access: ServantAccess,
    private readonly identity: IdentityService,
    private readonly repo: SupervisionRepository,
    private readonly log: AccessLogRepository,
    private readonly moduleRef: ModuleRef,
  ) {}

  private reader?: NotebookReader;
  private books?: LibraryReader | null;

  private notebook(): NotebookReader {
    this.reader ??= this.moduleRef.get<NotebookReader>(NOTEBOOK_READER, { strict: false });
    return this.reader;
  }

  private features(): FeatureGate {
    return this.moduleRef.get<FeatureGate>(FEATURE_GATE, { strict: false });
  }

  private library(): LibraryReader | null {
    if (this.books === undefined) {
      try {
        this.books = this.moduleRef.get<LibraryReader>(LIBRARY_READER, { strict: false });
      } catch {
        this.books = null;
      }
    }
    return this.books;
  }

  /** The board of the profile's school year, its own row marked. Runs as system work. */
  async forProfile(
    tenantId: string,
    profileId: string,
    period: BoardPeriod,
    now = new Date(),
  ): Promise<Board & { me: BoardRow | null }> {
    return this.system.forTenantInRequest(tenantId, 'leaderboard.profile', async () => {
      const today = cairoToday(now);
      const year = (await this.identity.personFacts(tenantId, [profileId])).get(
        profileId,
      )?.studyYear;
      const board = await this.build(year ?? null, period, today, profileId);
      if (!board.rules) {
        board.rules = (await this.notebook().pointsBetween([profileId], today, today)).get(
          profileId,
        )!.values;
      }
      return { ...board, me: board.rows.find((r) => r.me) ?? null };
    });
  }

  /**
   * A servant's board of one school year among those of the people he follows (all of them
   * for the priest), within his assignment's scope. Rows of the people he follows carry their
   * person_ref and are logged. A board that is off (feature leaderboard) is shown to the
   * servants neither (design section 10): only people who have it are on it, and a year where
   * nobody he follows has it is 403 feature_disabled.
   */
  async forServant(
    accountId: string,
    studyYear: number | null,
    period: BoardPeriod,
    now = new Date(),
  ): Promise<Board & { studyYears: number[] }> {
    return this.access.run(accountId, 'leaderboard.servant', async (servant) => {
      const today = cairoToday(now);
      const reach = this.access.reach(servant);
      // The people he follows: members of his cohorts within his scope (boys, girls, year).
      const followed = reach.all
        ? null
        : await this.access.followed(servant, await this.repo.membersOf([...reach.cohortIds]));
      const all = await this.identity.boardMembers('all');
      const servants = await this.repo.withGrants(all.map((m) => m.profileId));
      const candidates = all.filter((m) => !servants.has(m.profileId));
      const features = await this.features().effective(
        candidates.map((m) => ({ profileId: m.profileId, tenantId: servant.tenantId })),
      );
      const hasBoard = (id: string) => features.get(id)?.includes('leaderboard') ?? false;
      const mine = candidates.filter((m) => followed === null || followed.has(m.profileId));
      const yearsOf = (members: typeof mine) =>
        [...new Set(members.map((m) => m.studyYear))].sort((a, b) => a - b);
      const followedYears = yearsOf(mine);
      const years = yearsOf(mine.filter((m) => hasBoard(m.profileId)));
      const year = studyYear ?? years[0] ?? null;
      const off = () => new CoreError('feature_disabled', 'The board is off for these people');
      if (year !== null && !years.includes(year)) {
        if (followedYears.includes(year)) throw off();
        throw new CoreError('forbidden', 'You follow no one in this school year');
      }
      if (year === null && followedYears.length > 0) throw off();
      const board = await this.build(year, period, today, null, hasBoard);
      const rows = board.rows.map((r) => ({
        ...r,
        personRef: followed === null || followed.has(r.profileId) ? r.personRef : null,
      }));
      await this.log.record(
        rows
          .filter((r) => r.personRef !== null)
          .map((r) => ({
            tenantId: servant.tenantId,
            profileId: r.profileId,
            readerProfileId: servant.profileId,
            readerAccountId: servant.accountId,
            what: 'leaderboard',
            detail: `${board.from}..${board.to}`,
          })),
      );
      return { ...board, rows, studyYears: years };
    });
  }

  private async build(
    year: number | null,
    period: BoardPeriod,
    today: Day,
    meId: string | null,
    include: (profileId: string) => boolean = () => true,
  ): Promise<Board> {
    const { from, to } = periodRange(period, today);
    const empty: Board = { studyYear: year, period, from, to, rules: null, rows: [] };
    if (year === null) return empty;
    const candidates = await this.identity.boardMembers([year]);
    const servants = await this.repo.withGrants(candidates.map((m) => m.profileId));
    const members = candidates.filter((m) => !servants.has(m.profileId) && include(m.profileId));
    if (members.length === 0) return empty;
    const ids = members.map((m) => m.profileId);
    const [points, books] = await Promise.all([
      this.notebook().pointsBetween(ids, from, to),
      this.library()?.finishedBetween(ids, cairoDayStart(from), cairoDayStart(dayAfter(to))) ??
        Promise.resolve(new Map<string, number>()),
    ]);
    const rows = rank(
      members.map((m) => {
        const p = points.get(m.profileId)!;
        const parts = score(
          {
            itemsDone: p.itemsDone,
            completeDays: p.completeDays,
            books: books.get(m.profileId) ?? 0,
          },
          p.values,
        );
        return {
          profileId: m.profileId,
          personRef: m.personRef,
          name: boardName(m.displayName),
          points: parts.points,
          parts,
          me: m.profileId === meId,
        };
      }),
    );
    const asker = meId ? points.get(meId) : undefined;
    return { ...empty, rules: (asker ?? points.get(ids[0]!)!).values, rows };
  }
}
