import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import type { Tier } from '../domain/matching';

export type LinkState =
  'provisional' | 'pending' | 'approved' | 'rejected' | 'not_found' | 'question';
export type LinkSource = 'join' | 'sibling';

export interface LinkRequestRow {
  id: string;
  tenantId: string;
  accountId: string;
  profileId: string | null;
  candidateIds: string[];
  tier: Tier;
  state: LinkState;
  twin: boolean;
  source: LinkSource;
  role: 'self' | 'guardian';
  typedName: string;
  typedBirthDate: Date;
  phoneHash: string;
  linkedAt: Date | null;
  createdAt: Date;
}

/** link_request. */
@Injectable()
export class LinkRequestRepository {
  constructor(private readonly db: Db) {}

  async findByOp(accountId: string, opId: string): Promise<LinkRequestRow | null> {
    const row = await this.db.client.linkRequest.findUnique({
      where: { accountId_opId: { accountId, opId } },
    });
    return row ? toRow(row) : null;
  }

  async attemptsSince(accountId: string, since: Date): Promise<number> {
    return this.db.client.linkRequest.count({ where: { accountId, createdAt: { gte: since } } });
  }

  async find(id: string): Promise<LinkRequestRow | null> {
    const row = await this.db.client.linkRequest.findUnique({ where: { id } });
    return row ? toRow(row) : null;
  }

  /** Open requests (provisional or pending) that point to any of these profiles. */
  async openFor(profileIds: string[]): Promise<LinkRequestRow[]> {
    const rows = await this.db.client.linkRequest.findMany({
      where: {
        state: { in: ['provisional', 'pending'] },
        OR: [{ profileId: { in: profileIds } }, { candidateIds: { hasSome: profileIds } }],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toRow);
  }

  async decide(
    id: string,
    input: {
      state: LinkState;
      decidedBy: string;
      decidedAt: Date;
      profileId?: string;
      linkedAt?: Date;
    },
  ): Promise<LinkRequestRow> {
    return toRow(await this.db.client.linkRequest.update({ where: { id }, data: input }));
  }

  async create(input: {
    tenantId: string;
    accountId: string;
    opId: string;
    profileId: string | null;
    candidateIds: string[];
    tier: Tier;
    state: LinkState;
    twin: boolean;
    source?: LinkSource;
    role?: 'self' | 'guardian';
    typedName: string;
    typedBirthDate: Date;
    phoneHash: string;
    linkedAt: Date | null;
  }): Promise<LinkRequestRow> {
    return toRow(await this.db.client.linkRequest.create({ data: input }));
  }
}

function toRow(r: {
  id: string;
  tenantId: string;
  accountId: string;
  profileId: string | null;
  candidateIds: string[];
  tier: string;
  state: string;
  twin: boolean;
  source: string;
  role: string;
  typedName: string;
  typedBirthDate: Date;
  phoneHash: string;
  linkedAt: Date | null;
  createdAt: Date;
}): LinkRequestRow {
  return {
    id: r.id,
    tenantId: r.tenantId,
    accountId: r.accountId,
    profileId: r.profileId,
    candidateIds: r.candidateIds,
    tier: r.tier as Tier,
    state: r.state as LinkState,
    twin: r.twin,
    source: r.source as LinkSource,
    role: r.role as 'self' | 'guardian',
    typedName: r.typedName,
    typedBirthDate: r.typedBirthDate,
    phoneHash: r.phoneHash,
    linkedAt: r.linkedAt,
    createdAt: r.createdAt,
  };
}
