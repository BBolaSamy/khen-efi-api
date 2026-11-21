import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { SystemWork } from '../../../platform/database/system-work';
import { CoreError } from '../../../platform/errors/core-error';
import { Outbox } from '../../../platform/outbox/outbox';
import { RateLimiter } from '../../../platform/rate-limit/rate-limiter';
import { type Day, dateToDay, dayToDate } from '../../../shared/day';
import { ProfileLinked } from '../events';
import {
  decideJoin,
  JOIN_ATTEMPTS_PER_DAY,
  JOIN_ATTEMPTS_PER_IP_PER_DAY,
} from '../domain/join';
import { match } from '../domain/matching';
import { AccountRepository } from '../infra/account.repository';
import { LinkRequestRepository, LinkRequestRow } from '../infra/link-request.repository';
import { PersonRepository } from '../infra/person.repository';
import { PhoneHasher } from './phone-hasher';
import { ProfilesService } from './profiles.service';

const DAY_MS = 24 * 60 * 60_000;

export interface JoinEntry {
  opId: string;
  name: string;
  birthDate: Day;
  phone: string;
}

/** What the guardian is told. Never a name or anything else he did not type. */
export interface JoinResult {
  outcome: 'linked' | 'pending' | 'not_found';
  profileId: string | null;
  requestId: string | null;
}

/**
 * A guardian links a child by typing his data once (design section 7). The match reads the
 * unlinked people of the church, so it runs as system work for that church, after the
 * caller's own limits are checked.
 */
@Injectable()
export class JoinService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly system: SystemWork,
    private readonly limiter: RateLimiter,
    private readonly hasher: PhoneHasher,
    private readonly people: PersonRepository,
    private readonly requests: LinkRequestRepository,
    private readonly accounts: AccountRepository,
    private readonly profiles: ProfilesService,
    private readonly outbox: Outbox,
  ) {}

  async join(accountId: string, ip: string, entry: JoinEntry, now = new Date()): Promise<JoinResult> {
    const tenantId = this.config.integrationTenantId;
    if (!tenantId) throw new CoreError('conflict', 'Joining is not open yet');
    const phoneHash = this.hasher.hash(entry.phone);
    if (!phoneHash) {
      throw new CoreError('validation_failed', 'Not a mobile number', {
        fields: [{ field: 'phone', problems: ['phone must be an Egyptian mobile number'] }],
      });
    }
    this.limiter.consume(`join:ip:${ip}`, JOIN_ATTEMPTS_PER_IP_PER_DAY, DAY_MS);

    return this.system.forTenantInRequest(tenantId, 'profiles.join', async () => {
      const earlier = await this.requests.findByOp(accountId, entry.opId);
      if (earlier) return toResult(earlier);
      const tries = await this.requests.attemptsSince(accountId, new Date(now.getTime() - DAY_MS));
      if (tries >= JOIN_ATTEMPTS_PER_DAY) {
        throw new CoreError('rate_limited', 'Too many attempts today', {
          retry_after_seconds: 24 * 60 * 60,
        });
      }

      const rows = await this.people.candidates(
        tenantId,
        dayToDate(entry.birthDate),
        phoneHash,
        accountId,
      );
      const result = match(
        { name: entry.name, birthDate: entry.birthDate, phoneHash },
        rows.map((r) => ({
          personRef: r.personRef,
          name: r.name,
          birthDate: r.birthDate ? dateToDay(r.birthDate) : null,
          phoneHashes: r.phoneHashes,
        })),
      );
      const byRef = new Map(rows.map((r) => [r.personRef, r]));
      const target = result.candidate ? byRef.get(result.candidate.personRef)! : null;
      const state = decideJoin(
        result,
        target && {
          linked: target.linked,
          hasData: await this.profiles.hasSpiritualData(target.profileId),
        },
      );

      const linked = state === 'provisional';
      const request = await this.requests.create({
        tenantId,
        accountId,
        opId: entry.opId,
        profileId: target?.profileId ?? null,
        candidateIds: result.candidates.map((c) => byRef.get(c.personRef)!.profileId),
        tier: result.tier,
        state,
        twin: false,
        typedName: entry.name.trim(),
        typedBirthDate: dayToDate(entry.birthDate),
        phoneHash,
        linkedAt: linked ? now : null,
      });
      if (linked && target) {
        await this.accounts.addLink(accountId, tenantId, target.profileId, 'guardian');
        await this.outbox.publish(ProfileLinked, {
          profile_id: target.profileId,
          person_ref: target.personRef,
          account_id: accountId,
        });
      }
      return toResult(request);
    });
  }
}

function toResult(r: LinkRequestRow): JoinResult {
  switch (r.state) {
    case 'provisional':
    case 'approved':
      return { outcome: 'linked', profileId: r.profileId, requestId: r.id };
    case 'pending':
      return { outcome: 'pending', profileId: null, requestId: r.id };
    default:
      return { outcome: 'not_found', profileId: null, requestId: null };
  }
}
