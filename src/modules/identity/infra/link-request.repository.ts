import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import type { Tier } from '../domain/matching';

export type LinkState =
  'provisional' | 'pending' | 'approved' | 'rejected' | 'not_found' | 'question';
export type LinkSource = 'join' | 'sibling' | 'written';

/** What the person wrote when joining from a class link (S-080). */
export interface WrittenProfile {
  cohortId: string;
  gender: 'male' | 'female';
  studyYear: number;
  phone: string;
  fatherPhone: string | null;
  motherPhone: string | null;
}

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
  decidedAt: Date | null;
  /** written requests only. */
  written: WrittenProfile | null;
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

  /** The account's own requests, newest first (its "waiting for approval" screen). */
  async ofAccount(accountId: string): Promise<LinkRequestRow[]> {
    const rows = await this.db.client.linkRequest.findMany({
      where: { accountId, state: { in: ['pending', 'provisional', 'approved', 'rejected'] } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 20,
    });
    return rows.map(toRow);
  }

  /**
   * Open requests (provisional or pending) that point to any of these profiles, or that were
   * sent to any of these cohorts from a class link (written profiles, S-080).
   */
  async openFor(profileIds: string[], cohortIds: string[] = []): Promise<LinkRequestRow[]> {
    const rows = await this.db.client.linkRequest.findMany({
      where: {
        state: { in: ['provisional', 'pending'] },
        OR: [
          { profileId: { in: profileIds } },
          { candidateIds: { hasSome: profileIds } },
          { cohortId: { in: cohortIds } },
        ],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toRow);
  }

  async decide(
    id: string,
    input: {
      state: LinkState;
      /** null: decided by the class link itself (S-080). */
      decidedBy: string | null;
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
    written?: WrittenProfile | null;
  }): Promise<LinkRequestRow> {
    const { written, ...rest } = input;
    return toRow(
      await this.db.client.linkRequest.create({
        data: { ...rest, ...(written ?? {}) },
      }),
    );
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
  decidedAt: Date | null;
  cohortId: string | null;
  gender: string | null;
  studyYear: number | null;
  phone: string | null;
  fatherPhone: string | null;
  motherPhone: string | null;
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
    decidedAt: r.decidedAt,
    written:
      r.source === 'written' && r.cohortId && r.studyYear !== null && r.phone
        ? {
            cohortId: r.cohortId,
            gender: r.gender as 'male' | 'female',
            studyYear: r.studyYear,
            phone: r.phone,
            fatherPhone: r.fatherPhone,
            motherPhone: r.motherPhone,
          }
        : null,
  };
}
