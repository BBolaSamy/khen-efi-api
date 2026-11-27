import { Injectable } from '@nestjs/common';
import { dayToDate } from '../../../platform/time/day';
import { PersonRecord, phoneHashes } from '../domain/person';
import { MemberFacts, PersonRepository } from '../infra/person.repository';
import { PhoneHasher } from './phone-hasher';

export interface PersonUpsert {
  profileId: string;
  created: boolean;
  archived: boolean;
}

/**
 * People synced from Church Admin: one profile per (tenant, person_ref). Runs in system mode
 * (the integration request, or SystemWork). Spiritual data is never touched here.
 */
@Injectable()
export class PeopleService {
  constructor(
    private readonly people: PersonRepository,
    private readonly phones: PhoneHasher,
  ) {}

  async ensureTenant(tenantId: string, name: string): Promise<void> {
    await this.people.ensureTenant(tenantId, name);
  }

  /** The church's name (the tenant table holds no personal data). */
  async tenantName(tenantId: string): Promise<string | null> {
    return this.people.tenantName(tenantId);
  }

  async profileIdOf(tenantId: string, personRef: string): Promise<string | null> {
    return (await this.people.findByRef(tenantId, personRef))?.profileId ?? null;
  }

  /** The Church Admin person behind a profile; null for a profile that is not one. */
  async personRefOf(profileId: string): Promise<string | null> {
    const [row] = await this.people.held([profileId]);
    return row?.personRef ?? null;
  }

  /** The servant (or priest) behind each account, by name. */
  async accountNames(accountIds: string[]): Promise<Map<string, string>> {
    return this.people.selfNames(accountIds);
  }

  /** Display names (as Church Admin writes them), for "who follows me". */
  async names(profileIds: string[]): Promise<Map<string, string>> {
    const rows = profileIds.length === 0 ? [] : await this.people.held(profileIds);
    return new Map(rows.map((r) => [r.id, r.displayName]));
  }

  async memberFacts(profileIds: string[]): Promise<MemberFacts[]> {
    return profileIds.length === 0 ? [] : this.people.memberFacts(profileIds);
  }

  /** Gender and study year: what an assignment's scope (boys, girls, year) looks at. */
  async facts(
    tenantId: string,
    profileIds: string[],
  ): Promise<Map<string, { gender: string | null; studyYear: number | null }>> {
    const rows = await this.people.facts(tenantId, profileIds);
    return new Map(rows.map((r) => [r.id, { gender: r.gender, studyYear: r.studyYear }]));
  }

  /** Creates or updates the person's profile. A deleted person is archived, never removed. */
  async upsert(tenantId: string, person: PersonRecord): Promise<PersonUpsert> {
    const fields = {
      displayName: person.name.trim(),
      gender: person.gender,
      birthDate: person.birthDate ? dayToDate(person.birthDate) : null,
      studyYear: person.studyYear,
      familyRef: person.familyRef,
      state: person.deleted ? ('archived' as const) : ('active' as const),
    };
    const existing = await this.people.findByRef(tenantId, person.personRef);
    const profileId = existing
      ? existing.profileId
      : await this.people.create(tenantId, person.personRef, fields);
    if (existing) await this.people.update(profileId, fields);
    await this.people.replacePhones(
      tenantId,
      profileId,
      phoneHashes(person.phones, (raw) => this.phones.hash(raw)),
    );
    return { profileId, created: !existing, archived: person.deleted };
  }
}
