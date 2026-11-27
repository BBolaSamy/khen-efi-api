import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CoreError } from '../../../platform/errors/core-error';
import { Outbox } from '../../../platform/outbox/outbox';
import { type Day, dateToDay } from '../../../platform/time/day';
import { stageForStudyYear } from '../domain/profile';
import { LinkRejected, ProfileLinked } from '../events';
import type { Tier } from '../domain/matching';
import { AccountRepository } from '../infra/account.repository';
import {
  LinkRequestRepository,
  LinkRequestRow,
  LinkSource,
  LinkState,
  WrittenProfile,
} from '../infra/link-request.repository';
import { PersonRepository } from '../infra/person.repository';
import { ProfileContactRepository } from '../infra/profile-contact.repository';
import { ProfilesService } from './profiles.service';

/** The person_ref of a profile written in the app (S-080): no Church Admin record behind it. */
export const CORE_REF_PREFIX = 'core:';

/** A person as Church Admin holds him, next to what the guardian typed. */
export interface HeldPerson {
  profileId: string;
  personRef: string | null;
  name: string;
  birthDate: Day | null;
  /** Whose number the typed phone is in Church Admin: the person's, the father's... */
  phoneMatches: string | null;
}

export interface LinkRequestView {
  id: string;
  state: LinkState;
  tier: Tier;
  twin: boolean;
  /**
   * join: typed by the guardian; sibling: an accepted sibling suggestion; written: a profile
   * the person wrote from the class link (S-080), with `written` filled.
   */
  source: LinkSource;
  typedName: string;
  typedBirthDate: Day;
  createdAt: Date;
  written: WrittenProfile | null;
  /** The person linked or proposed; several when the servant must choose. */
  held: HeldPerson[];
}

/**
 * The servant's side of linking (design section 7, S-033). Runs as system work for the
 * church; supervision checks that the caller is assigned to the cohort first.
 */
@Injectable()
export class LinkReviewService {
  constructor(
    private readonly requests: LinkRequestRepository,
    private readonly accounts: AccountRepository,
    private readonly people: PersonRepository,
    private readonly outbox: Outbox,
    private readonly profiles: ProfilesService,
    private readonly contacts: ProfileContactRepository,
  ) {}

  /** The profile a Church Admin account opens as "self": the servant behind the session. */
  async selfProfile(accountId: string): Promise<{ profileId: string; tenantId: string } | null> {
    return this.accounts.selfProfile(accountId);
  }

  /** The profiles a request points to: the one linked or proposed, or every candidate. */
  async profilesOf(id: string): Promise<string[] | null> {
    const row = await this.requests.find(id);
    if (!row) return null;
    return [...new Set([...(row.profileId ? [row.profileId] : []), ...row.candidateIds])];
  }

  /** The cohort a written request was sent to, so the servant's reach can be checked. */
  async cohortOf(id: string): Promise<string | null> {
    return (await this.requests.find(id))?.written?.cohortId ?? null;
  }

  /** Open requests pointing to these profiles, or sent to these cohorts from a class link. */
  async openFor(profileIds: string[], cohortIds: string[] = []): Promise<LinkRequestView[]> {
    if (profileIds.length === 0 && cohortIds.length === 0) return [];
    const rows = await this.requests.openFor(profileIds, cohortIds);
    return this.views(rows);
  }

  /** The account's own requests and where each stands. */
  async ofAccount(accountId: string): Promise<LinkRequestRow[]> {
    return this.requests.ofAccount(accountId);
  }

  async view(id: string): Promise<LinkRequestView> {
    const row = await this.requests.find(id);
    if (!row) throw new CoreError('not_found', 'Unknown link request');
    return (await this.views([row]))[0]!;
  }

  /**
   * Confirms a provisional link, or links a pending one to the chosen person (needed when
   * there are several candidates). Approving twice changes nothing.
   */
  async approve(
    id: string,
    deciderId: string,
    chosenProfileId?: string,
    newProfile = false,
    now = new Date(),
  ) {
    const row = await this.requests.find(id);
    if (!row) throw new CoreError('not_found', 'Unknown link request');
    if (row.state === 'approved') return this.view(id);
    if (newProfile && !row.written) {
      throw new CoreError('validation_failed', 'Only a written profile can become a new profile', {
        fields: [
          { field: 'new_profile', problems: ['new_profile needs a request from a class link'] },
        ],
      });
    }
    if (row.written && row.state === 'pending') {
      return this.approveWritten(row, row.written, deciderId, chosenProfileId, newProfile, now);
    }
    if (row.state === 'provisional') {
      await this.requests.decide(id, { state: 'approved', decidedBy: deciderId, decidedAt: now });
      return this.view(id);
    }
    if (row.state !== 'pending') throw new CoreError('conflict', `This request is ${row.state}`);

    const choices = row.profileId ? [row.profileId] : row.candidateIds;
    const profileId = chosenProfileId ?? (choices.length === 1 ? choices[0] : undefined);
    if (!profileId || !choices.includes(profileId)) {
      throw new CoreError('validation_failed', 'Choose one of the proposed people', {
        fields: [{ field: 'person_ref', problems: ['person_ref must be one of the candidates'] }],
      });
    }
    await this.accounts.addLink(row.accountId, row.tenantId, profileId, row.role);
    await this.requests.decide(id, {
      state: 'approved',
      decidedBy: deciderId,
      decidedAt: now,
      profileId,
      linkedAt: now,
    });
    const [held] = await this.people.held([profileId]);
    await this.outbox.publish(ProfileLinked, {
      profile_id: profileId,
      person_ref: held?.personRef ?? '',
      account_id: row.accountId,
    });
    return this.view(id);
  }

  /**
   * A profile the person wrote (S-080): the servant links it to the person suggested from
   * Church Admin, or makes it a new profile (enrolled in its school year's stage). Either way
   * the numbers the person wrote are kept for the servant, and the account is linked.
   */
  private async approveWritten(
    row: LinkRequestRow,
    written: WrittenProfile,
    deciderId: string,
    chosenProfileId: string | undefined,
    newProfile: boolean,
    now: Date,
  ) {
    let profileId: string;
    if (newProfile) {
      if (chosenProfileId) {
        throw new CoreError('validation_failed', 'Choose a person or a new profile, not both', {
          fields: [{ field: 'person_ref', problems: ['person_ref and new_profile together'] }],
        });
      }
      profileId = await this.people.create(row.tenantId, `${CORE_REF_PREFIX}${randomUUID()}`, {
        displayName: row.typedName,
        gender: written.gender,
        birthDate: row.typedBirthDate,
        studyYear: written.studyYear,
        familyRef: null,
        state: 'active',
      });
      await this.profiles.announceCreated({
        profileId,
        tenantId: row.tenantId,
        stage: stageForStudyYear(written.studyYear) ?? 'primary',
      });
    } else {
      const chosen =
        chosenProfileId ?? (row.candidateIds.length === 1 ? row.candidateIds[0] : undefined);
      if (!chosen || !row.candidateIds.includes(chosen)) {
        throw new CoreError('validation_failed', 'Choose a suggested person or a new profile', {
          fields: [
            {
              field: 'person_ref',
              problems: ['person_ref must be a suggested person, or send new_profile: true'],
            },
          ],
        });
      }
      profileId = chosen;
    }
    await this.contacts.save(row.tenantId, profileId, {
      phone: written.phone,
      fatherPhone: written.fatherPhone,
      motherPhone: written.motherPhone,
    });
    await this.accounts.addLink(row.accountId, row.tenantId, profileId, row.role);
    await this.requests.decide(row.id, {
      state: 'approved',
      decidedBy: deciderId,
      decidedAt: now,
      profileId,
      linkedAt: now,
    });
    const [held] = await this.people.held([profileId]);
    await this.outbox.publish(ProfileLinked, {
      profile_id: profileId,
      person_ref: held?.personRef ?? '',
      account_id: row.accountId,
    });
    return this.view(row.id);
  }

  /**
   * Rejects a request. A provisional link is removed, and the marks made during it are
   * deleted (notebook handles link.rejected). Rejecting twice changes nothing.
   */
  async reject(id: string, deciderId: string, now = new Date()) {
    const row = await this.requests.find(id);
    if (!row) throw new CoreError('not_found', 'Unknown link request');
    if (row.state === 'rejected') return this.view(id);
    if (row.state !== 'provisional' && row.state !== 'pending') {
      throw new CoreError('conflict', `This request is ${row.state}`);
    }
    await this.requests.decide(id, { state: 'rejected', decidedBy: deciderId, decidedAt: now });
    if (row.state === 'provisional' && row.profileId) {
      await this.accounts.removeLink(row.accountId, row.profileId);
      await this.outbox.publish(LinkRejected, {
        profile_id: row.profileId,
        account_id: row.accountId,
        since: (row.linkedAt ?? row.createdAt).toISOString(),
      });
    }
    return this.view(id);
  }

  /** Confirms every provisional high-tier link among these profiles. */
  async approveAllHigh(profileIds: string[], deciderId: string, now = new Date()): Promise<number> {
    const rows = (await this.requests.openFor(profileIds)).filter(
      (r) => r.state === 'provisional' && r.tier === 'high',
    );
    for (const r of rows) {
      await this.requests.decide(r.id, { state: 'approved', decidedBy: deciderId, decidedAt: now });
    }
    return rows.length;
  }

  private async views(rows: LinkRequestRow[]): Promise<LinkRequestView[]> {
    const ids = [
      ...new Set(rows.flatMap((r) => [...(r.profileId ? [r.profileId] : []), ...r.candidateIds])),
    ];
    const held = new Map((await this.people.held(ids)).map((p) => [p.id, p]));
    return rows.map((r) => {
      const pointed = r.profileId ? [r.profileId] : r.candidateIds;
      return {
        id: r.id,
        state: r.state,
        tier: r.tier,
        twin: r.twin,
        source: r.source,
        typedName: r.typedName,
        typedBirthDate: dateToDay(r.typedBirthDate),
        createdAt: r.createdAt,
        written: r.written,
        held: pointed.flatMap((pid) => {
          const p = held.get(pid);
          if (!p) return [];
          return [
            {
              profileId: p.id,
              personRef: p.personRef,
              name: p.displayName,
              birthDate: p.birthDate ? dateToDay(p.birthDate) : null,
              phoneMatches: p.phones.find((ph) => ph.phoneHash === r.phoneHash)?.relation ?? null,
            },
          ];
        }),
      };
    });
  }
}
