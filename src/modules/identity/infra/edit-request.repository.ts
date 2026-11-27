import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Db } from '../../../platform/database/db';
import type { EditValues } from '../domain/edit-request';

export type EditState = 'pending' | 'approved' | 'rejected' | 'withdrawn';

export interface EditRequestRow {
  id: string;
  tenantId: string;
  profileId: string;
  accountId: string;
  changes: EditValues;
  current: EditValues;
  note: string | null;
  state: EditState;
  appliedIn: 'core' | 'church_admin' | null;
  decidedBy: string | null;
  decidedAt: Date | null;
  reason: string | null;
  createdAt: Date;
}

type Raw = Prisma.EditRequestGetPayload<object>;

function toRow(r: Raw): EditRequestRow {
  return {
    id: r.id,
    tenantId: r.tenantId,
    profileId: r.profileId,
    accountId: r.accountId,
    changes: r.changes as EditValues,
    current: r.current as EditValues,
    note: r.note,
    state: r.state as EditState,
    appliedIn: r.appliedIn as EditRequestRow['appliedIn'],
    decidedBy: r.decidedBy,
    decidedAt: r.decidedAt,
    reason: r.reason,
    createdAt: r.createdAt,
  };
}

/**
 * edit_request: what a person asked to change, and the servant's decision (S-083). The
 * profile's own rows, or system work for the servant's review (row-level security).
 */
@Injectable()
export class EditRequestRepository {
  constructor(private readonly db: Db) {}

  async byOp(accountId: string, opId: string): Promise<EditRequestRow | null> {
    const r = await this.db.client.editRequest.findUnique({
      where: { accountId_opId: { accountId, opId } },
    });
    return r ? toRow(r) : null;
  }

  async find(id: string): Promise<EditRequestRow | null> {
    const r = await this.db.client.editRequest.findUnique({ where: { id } });
    return r ? toRow(r) : null;
  }

  async pendingOf(profileId: string): Promise<EditRequestRow | null> {
    const r = await this.db.client.editRequest.findFirst({
      where: { profileId, state: 'pending' },
    });
    return r ? toRow(r) : null;
  }

  async create(input: {
    tenantId: string;
    profileId: string;
    accountId: string;
    opId: string;
    changes: EditValues;
    current: EditValues;
    note: string | null;
  }): Promise<EditRequestRow> {
    const r = await this.db.client.editRequest.create({
      data: {
        ...input,
        changes: input.changes as Prisma.InputJsonValue,
        current: input.current as Prisma.InputJsonValue,
      },
    });
    return toRow(r);
  }

  /** The profile's requests, newest first. */
  async ofProfile(profileId: string, limit = 20): Promise<EditRequestRow[]> {
    const rows = await this.db.client.editRequest.findMany({
      where: { profileId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });
    return rows.map(toRow);
  }

  /** The waiting requests of these profiles, oldest first (system work). */
  async pendingFor(profileIds: string[]): Promise<EditRequestRow[]> {
    if (profileIds.length === 0) return [];
    const rows = await this.db.client.editRequest.findMany({
      where: { profileId: { in: profileIds }, state: 'pending' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toRow);
  }

  /** Decides a waiting request; false when it was decided already. */
  async decide(
    id: string,
    d: {
      state: Exclude<EditState, 'pending'>;
      appliedIn: 'core' | 'church_admin' | null;
      decidedBy: string | null;
      decidedAt: Date;
      reason: string | null;
    },
  ): Promise<boolean> {
    const res = await this.db.client.editRequest.updateMany({
      where: { id, state: 'pending' },
      data: d,
    });
    return res.count > 0;
  }
}
