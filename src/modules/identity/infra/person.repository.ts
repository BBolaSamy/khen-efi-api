import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Db } from '../../../platform/database/db';
import type { PhoneRelation } from '../domain/person';

export interface PersonRow {
  profileId: string;
  state: string;
}

export interface PersonFields {
  displayName: string;
  gender: string | null;
  birthDate: Date | null;
  studyYear: number | null;
  familyRef: string | null;
  state: 'active' | 'archived';
}

/** Profiles that stand for a Church Admin person, and their phone HMACs. System mode only. */
@Injectable()
export class PersonRepository {
  constructor(private readonly db: Db) {}

  async ensureTenant(id: string, name: string): Promise<void> {
    await this.db.client.tenant.upsert({ where: { id }, update: {}, create: { id, name } });
  }

  async tenantName(tenantId: string): Promise<string | null> {
    const row = await this.db.client.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true },
    });
    return row?.name ?? null;
  }

  async findByRef(tenantId: string, personRef: string): Promise<PersonRow | null> {
    const row = await this.db.client.profile.findUnique({
      where: { tenantId_personRef: { tenantId, personRef } },
      select: { id: true, state: true },
    });
    return row ? { profileId: row.id, state: row.state } : null;
  }

  async create(tenantId: string, personRef: string, fields: PersonFields): Promise<string> {
    const row = await this.db.client.profile.create({
      data: { tenantId, personRef, ...fields },
      select: { id: true },
    });
    return row.id;
  }

  async update(profileId: string, fields: PersonFields): Promise<void> {
    await this.db.client.profile.update({ where: { id: profileId }, data: fields });
  }

  /**
   * Active profiles opened in the app (linked to an account) with a school year, of these
   * years or of all: the points board (S-086). System work for one church.
   */
  async boardMembers(
    years: number[] | 'all',
  ): Promise<
    { profileId: string; displayName: string; studyYear: number; personRef: string | null }[]
  > {
    const rows = await this.db.client.profile.findMany({
      where: {
        state: 'active',
        studyYear: years === 'all' ? { not: null } : { in: years },
        accounts: { some: {} },
      },
      select: { id: true, displayName: true, studyYear: true, personRef: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((r) => ({
      profileId: r.id,
      displayName: r.displayName,
      studyYear: r.studyYear!,
      personRef: r.personRef,
    }));
  }

  /** What a person may ask to change, as the profile holds it (S-083). */
  async editable(profileId: string): Promise<{
    personRef: string | null;
    displayName: string;
    birthDate: Date | null;
    gender: string | null;
    studyYear: number | null;
  } | null> {
    return this.db.client.profile.findUnique({
      where: { id: profileId },
      select: {
        personRef: true,
        displayName: true,
        birthDate: true,
        gender: true,
        studyYear: true,
      },
    });
  }

  /** Changes some of a profile's own facts (an approved edit of a profile written in the app). */
  async patch(
    profileId: string,
    fields: Partial<Pick<PersonFields, 'displayName' | 'gender' | 'birthDate' | 'studyYear'>>,
  ): Promise<void> {
    if (Object.keys(fields).length === 0) return;
    await this.db.client.profile.update({ where: { id: profileId }, data: fields });
  }

  /** Replaces the person's phone HMACs with exactly these. */
  async replacePhones(
    tenantId: string,
    profileId: string,
    phones: { relation: PhoneRelation; phoneHash: string }[],
  ): Promise<void> {
    await this.db.client.personPhone.deleteMany({ where: { profileId } });
    if (phones.length === 0) return;
    await this.db.client.personPhone.createMany({
      data: phones.map((p) => ({ tenantId, profileId, ...p })),
      skipDuplicates: true,
    });
  }

  /** What Church Admin holds about these people, for the servant's review. */
  async held(profileIds: string[]): Promise<
    {
      id: string;
      personRef: string | null;
      displayName: string;
      birthDate: Date | null;
      phones: { relation: string; phoneHash: string }[];
    }[]
  > {
    return this.db.client.profile.findMany({
      where: { id: { in: profileIds } },
      select: {
        id: true,
        personRef: true,
        displayName: true,
        birthDate: true,
        phones: { select: { relation: true, phoneHash: true } },
      },
    });
  }

  /**
   * Unlinked active people of the same Church Admin families as these profiles, with a
   * birth date: the siblings to suggest. Never the profiles themselves.
   */
  async siblingsOf(
    tenantId: string,
    profileIds: string[],
  ): Promise<{ id: string; displayName: string; siblingOf: string }[]> {
    const own = await this.db.client.profile.findMany({
      where: { tenantId, id: { in: profileIds }, familyRef: { not: null } },
      select: { id: true, familyRef: true },
    });
    if (own.length === 0) return [];
    const rows = await this.db.client.profile.findMany({
      where: {
        tenantId,
        state: 'active',
        personRef: { not: null },
        birthDate: { not: null },
        familyRef: { in: own.map((o) => o.familyRef!) },
        id: { notIn: profileIds },
        accounts: { none: {} },
      },
      select: { id: true, displayName: true, familyRef: true },
      orderBy: [{ birthDate: 'asc' }, { id: 'asc' }],
    });
    return rows.map((r) => ({
      id: r.id,
      displayName: r.displayName,
      siblingOf: own.find((o) => o.familyRef === r.familyRef)!.id,
    }));
  }

  /** person_ref, scope facts and whether anyone opens it, for each member (one query). */
  async memberFacts(profileIds: string[]): Promise<MemberFacts[]> {
    const rows = await this.db.client.profile.findMany({
      where: { id: { in: profileIds } },
      select: {
        id: true,
        personRef: true,
        gender: true,
        studyYear: true,
        state: true,
        _count: { select: { accounts: true } },
      },
    });
    return rows.map((r) => ({
      profileId: r.id,
      personRef: r.personRef,
      gender: r.gender,
      studyYear: r.studyYear,
      active: r.state === 'active',
      linked: r._count.accounts > 0,
    }));
  }

  /** The name of the profile each account opens as "self" (who set a rule). */
  async selfNames(accountIds: string[]): Promise<Map<string, string>> {
    if (accountIds.length === 0) return new Map();
    const rows = await this.db.client.accountProfile.findMany({
      where: { accountId: { in: accountIds }, role: 'self' },
      select: { accountId: true, profile: { select: { displayName: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const out = new Map<string, string>();
    for (const r of rows) if (!out.has(r.accountId)) out.set(r.accountId, r.profile.displayName);
    return out;
  }

  async facts(
    tenantId: string,
    profileIds: string[],
  ): Promise<{ id: string; gender: string | null; studyYear: number | null }[]> {
    return this.db.client.profile.findMany({
      where: { tenantId, id: { in: profileIds } },
      select: { id: true, gender: true, studyYear: true },
    });
  }

  /**
   * Active people of the church who share the birth date or one of the phones, minus those
   * this account already opens. With their phone HMACs and whether anyone opens them.
   */
  async candidates(
    tenantId: string,
    birthDate: Date,
    phoneHash: string,
    exceptAccountId: string,
  ): Promise<CandidateRow[]> {
    return this.findCandidates({
      tenantId,
      OR: [{ birthDate }, { phones: { some: { phoneHash } } }],
      accounts: { none: { accountId: exceptAccountId } },
    });
  }

  /** Inside a class invite: every member of the class is a candidate. */
  async candidatesAmong(
    tenantId: string,
    profileIds: string[],
    exceptAccountId: string,
  ): Promise<CandidateRow[]> {
    return this.findCandidates({
      tenantId,
      id: { in: profileIds },
      accounts: { none: { accountId: exceptAccountId } },
    });
  }

  private async findCandidates(where: Prisma.ProfileWhereInput): Promise<CandidateRow[]> {
    const rows = await this.db.client.profile.findMany({
      where: { ...where, state: 'active', personRef: { not: null } },
      select: {
        id: true,
        personRef: true,
        displayName: true,
        birthDate: true,
        familyRef: true,
        studyYear: true,
        phones: { select: { phoneHash: true } },
        _count: { select: { accounts: true } },
      },
      orderBy: { id: 'asc' },
      take: 50,
    });
    return rows.map((r) => ({
      profileId: r.id,
      personRef: r.personRef!,
      name: r.displayName,
      birthDate: r.birthDate,
      familyRef: r.familyRef,
      studyYear: r.studyYear,
      phoneHashes: r.phones.map((p) => p.phoneHash),
      linked: r._count.accounts > 0,
    }));
  }
}

export interface CandidateRow {
  profileId: string;
  personRef: string;
  name: string;
  birthDate: Date | null;
  familyRef: string | null;
  studyYear: number | null;
  phoneHashes: string[];
  linked: boolean;
}

export interface MemberFacts {
  profileId: string;
  personRef: string | null;
  gender: string | null;
  studyYear: number | null;
  active: boolean;
  /** At least one account opens the profile: the person has activated the app. */
  linked: boolean;
}
