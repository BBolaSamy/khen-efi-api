import { Injectable } from '@nestjs/common';
import { CoreError } from '../../../platform/errors/core-error';
import { Outbox } from '../../../platform/outbox/outbox';
import { type Day, dateToDay } from '../../../platform/time/day';
import { LinkRejected, ProfileLinked } from '../events';
import type { Tier } from '../domain/matching';
import { AccountRepository } from '../infra/account.repository';
import { LinkRequestRepository, LinkRequestRow, LinkState } from '../infra/link-request.repository';
import { PersonRepository } from '../infra/person.repository';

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
  /** join: typed by the guardian; sibling: an accepted sibling suggestion. */
  source: 'join' | 'sibling';
  typedName: string;
  typedBirthDate: Day;
  createdAt: Date;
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

  async openFor(profileIds: string[]): Promise<LinkRequestView[]> {
    if (profileIds.length === 0) return [];
    const rows = await this.requests.openFor(profileIds);
    return this.views(rows);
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
  async approve(id: string, deciderId: string, chosenProfileId?: string, now = new Date()) {
    const row = await this.requests.find(id);
    if (!row) throw new CoreError('not_found', 'Unknown link request');
    if (row.state === 'approved') return this.view(id);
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
