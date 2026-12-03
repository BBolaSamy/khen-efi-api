import { Injectable } from '@nestjs/common';
import { SystemWork } from '../../../platform/database/system-work';
import { UnitOfWork } from '../../../platform/database/unit-of-work';
import { CoreError } from '../../../platform/errors/core-error';
import { Outbox } from '../../../platform/outbox/outbox';
import { LinkRequested, ProfileLinked } from '../events';
import { decideJoin } from '../domain/join';
import { AccountRepository } from '../infra/account.repository';
import { LinkRequestRepository } from '../infra/link-request.repository';
import { PersonRepository } from '../infra/person.repository';
import { JoinResult, JoinService } from './join.service';
import { ProfilesService } from './profiles.service';

export interface SiblingSuggestion {
  /** The sibling's profile; accept it with this id. */
  id: string;
  /** His first name only, as Church Admin writes it. */
  firstName: string;
  /** The account's profile he is a sibling of. */
  siblingOf: string;
}

/**
 * "Is this also your child?" (design section 7): after a link, unlinked siblings from the
 * same Church Admin family. Accepting one goes through the same review as any link.
 */
@Injectable()
export class SiblingsService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly system: SystemWork,
    private readonly profiles: ProfilesService,
    private readonly people: PersonRepository,
    private readonly requests: LinkRequestRepository,
    private readonly accounts: AccountRepository,
    private readonly joins: JoinService,
    private readonly outbox: Outbox,
  ) {}

  async suggestions(accountId: string): Promise<SiblingSuggestion[]> {
    const out: SiblingSuggestion[] = [];
    for (const [tenantId, ids] of await this.guardedByChurch(accountId)) {
      const rows = await this.system.forTenantInRequest(tenantId, 'profiles.suggestions', () =>
        this.people.siblingsOf(tenantId, ids),
      );
      for (const r of rows) {
        out.push({
          id: r.id,
          firstName: r.displayName.trim().split(/\s+/)[0] ?? '',
          siblingOf: r.siblingOf,
        });
      }
    }
    return out;
  }

  async accept(
    accountId: string,
    siblingId: string,
    opId: string,
    now = new Date(),
  ): Promise<JoinResult> {
    for (const [tenantId, ids] of await this.guardedByChurch(accountId)) {
      const result = await this.system.forTenantInRequest(
        tenantId,
        'profiles.accept-sibling',
        async () => {
          const earlier = await this.requests.findByOp(accountId, opId);
          if (earlier) return this.joins.resultOf(earlier);
          const sibling = (await this.people.siblingsOf(tenantId, ids)).find(
            (s) => s.id === siblingId,
          );
          if (!sibling) return null;
          const [held] = await this.people.held([siblingId]);
          const empty = !(await this.profiles.hasSpiritualData(siblingId));
          const state = decideJoin(
            { tier: 'high', candidate: null, candidates: [] },
            { linked: false, hasData: !empty },
          );
          const request = await this.requests.create({
            tenantId,
            accountId,
            opId,
            profileId: siblingId,
            candidateIds: [siblingId],
            tier: 'high',
            state,
            twin: false,
            source: 'sibling',
            typedName: held!.displayName,
            typedBirthDate: held!.birthDate!,
            phoneHash: '',
            linkedAt: state === 'provisional' ? now : null,
          });
          if (state === 'pending') {
            await this.outbox.publish(LinkRequested, {
              request_id: request.id,
              profile_ids: [siblingId],
            });
          }
          if (state === 'provisional') {
            await this.accounts.addLink(accountId, tenantId, siblingId, 'guardian');
            await this.outbox.publish(ProfileLinked, {
              profile_id: siblingId,
              person_ref: held!.personRef ?? '',
              account_id: accountId,
            });
          }
          return this.joins.resultOf(request);
        },
      );
      if (result) return result;
    }
    throw new CoreError('not_found', 'Unknown suggestion');
  }

  /**
   * The profiles the account opens as a guardian, grouped by church. A self link (the person's
   * own account) brings no suggestions (owner, 3 December 2026): accepting one would make a
   * teen his sister's guardian.
   */
  private async guardedByChurch(accountId: string): Promise<Map<string, string[]>> {
    const linked = await this.uow.run({ accountId }, () => this.profiles.linkedRefs(accountId));
    const byChurch = new Map<string, string[]>();
    for (const p of linked.filter((l) => l.role === 'guardian'))
      byChurch.set(p.tenantId, [...(byChurch.get(p.tenantId) ?? []), p.profileId]);
    return byChurch;
  }
}
