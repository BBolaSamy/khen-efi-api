import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import type { Day } from '../../../platform/time/day';

/** Counts per Cairo day, keyed YYYY-MM-DD; a day with nothing is absent. */
export type PerDay = Map<Day, number>;

export interface IdentityCounts {
  totals: { accounts: number; profiles: number; linkedProfiles: number };
  perDay: {
    newAccounts: PerDay;
    newProfiles: PerDay;
    signIns: PerDay;
    joins: PerDay;
    linkRequests: PerDay;
  };
  /** Accounts with a session started or renewed since each instant. */
  activeAccounts: { day: number; week: number; month: number };
}

const CHURCH_ACCOUNTS =
  'SELECT DISTINCT account_id FROM account_profile WHERE tenant_id = $1::uuid';
const inRange = (column: string) =>
  `${column} >= ($2::date)::timestamp AT TIME ZONE 'Africa/Cairo'
   AND ${column} < ($3::date + 1)::timestamp AT TIME ZONE 'Africa/Cairo'`;
const cairoDay = (column: string) =>
  `to_char((${column} AT TIME ZONE 'Africa/Cairo')::date, 'YYYY-MM-DD')`;

/** Each daily series: the table, the timestamp, and which rows belong to the church. */
const SERIES = {
  newAccounts: { from: 'account', at: 'created_at', church: `id IN (${CHURCH_ACCOUNTS})` },
  newProfiles: { from: 'profile', at: 'created_at', church: 'tenant_id = $1::uuid' },
  signIns: { from: 'session', at: 'created_at', church: `account_id IN (${CHURCH_ACCOUNTS})` },
  joins: { from: 'account_profile', at: 'created_at', church: 'tenant_id = $1::uuid' },
  linkRequests: { from: 'link_request', at: 'created_at', church: 'tenant_id = $1::uuid' },
} as const;

/**
 * The dashboard's numbers from identity's tables (S-101): counts only, never a row. An
 * account belongs to the church when it opens one of the church's profiles; an account that
 * opens none (signed in, never joined) is counted nowhere. Runs in system mode for the church.
 */
@Injectable()
export class IdentityAdminCountsRepository {
  constructor(private readonly db: Db) {}

  async counts(
    tenantId: string,
    from: Day,
    to: Day,
    since: { day: Date; week: Date; month: Date },
  ): Promise<IdentityCounts> {
    const tx = this.db.client;
    const [totals] = await tx.$queryRaw<
      { accounts: number; profiles: number; linked_profiles: number }[]
    >`
      SELECT
        (SELECT count(DISTINCT account_id)::int FROM account_profile
          WHERE tenant_id = ${tenantId}::uuid) AS accounts,
        (SELECT count(*)::int FROM profile
          WHERE tenant_id = ${tenantId}::uuid AND state = 'active') AS profiles,
        (SELECT count(DISTINCT ap.profile_id)::int FROM account_profile ap
           JOIN profile p ON p.id = ap.profile_id AND p.state = 'active'
          WHERE ap.tenant_id = ${tenantId}::uuid) AS linked_profiles`;

    const perDay = {} as IdentityCounts['perDay'];
    for (const [name, s] of Object.entries(SERIES) as [
      keyof typeof SERIES,
      (typeof SERIES)[keyof typeof SERIES],
    ][]) {
      // Table and column names are the constants above, never taken from a request.
      const rows = await tx.$queryRawUnsafe<{ day: string; n: number }[]>(
        `SELECT ${cairoDay(s.at)} AS day, count(*)::int AS n FROM ${s.from}
          WHERE ${s.church} AND ${inRange(s.at)} GROUP BY 1`,
        tenantId,
        from,
        to,
      );
      perDay[name] = new Map(rows.map((r) => [r.day, r.n]));
    }

    const [active] = await tx.$queryRaw<{ day: number; week: number; month: number }[]>`
      SELECT
        count(DISTINCT account_id) FILTER (WHERE last_refreshed_at >= ${since.day})::int AS day,
        count(DISTINCT account_id) FILTER (WHERE last_refreshed_at >= ${since.week})::int AS week,
        count(DISTINCT account_id)::int AS month
        FROM session
       WHERE last_refreshed_at >= ${since.month}
         AND account_id IN (SELECT DISTINCT account_id FROM account_profile
                             WHERE tenant_id = ${tenantId}::uuid)`;

    return {
      totals: {
        accounts: totals?.accounts ?? 0,
        profiles: totals?.profiles ?? 0,
        linkedProfiles: totals?.linked_profiles ?? 0,
      },
      perDay,
      activeAccounts: { day: active?.day ?? 0, week: active?.week ?? 0, month: active?.month ?? 0 },
    };
  }
}
