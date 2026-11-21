import { Injectable } from '@nestjs/common';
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

  async facts(
    tenantId: string,
    profileIds: string[],
  ): Promise<{ id: string; gender: string | null; studyYear: number | null }[]> {
    return this.db.client.profile.findMany({
      where: { tenantId, id: { in: profileIds } },
      select: { id: true, gender: true, studyYear: true },
    });
  }
}
