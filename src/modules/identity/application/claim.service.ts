import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { UnitOfWork } from '../../../platform/database/unit-of-work';
import { CoreError } from '../../../platform/errors/core-error';
import { RateLimiter } from '../../../platform/rate-limit/rate-limiter';
import {
  CLAIM_CODE_MINUTES,
  claimCodeHash,
  newClaimCode,
  normalizeClaimCode,
} from '../domain/claim-code';
import { AccountRepository } from '../infra/account.repository';
import { ClaimCodeRepository } from '../infra/claim-code.repository';
import { ProfileRepository } from '../infra/profile.repository';
import { CHURCH_ADMIN_APP } from './provisioning.service';

const HOUR_MS = 60 * 60_000;
/** Claims per account and per IP per hour (assumption 104). */
export const CLAIMS_PER_ACCOUNT_PER_HOUR = 5;
export const CLAIMS_PER_IP_PER_HOUR = 20;

/**
 * A servant who is also a parent opens his servant notebook from the makhdoum app too
 * (design section 7): Church Admin shows a short code, the makhdoum app sends it back.
 */
@Injectable()
export class ClaimService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly uow: UnitOfWork,
    private readonly limiter: RateLimiter,
    private readonly codes: ClaimCodeRepository,
    private readonly profiles: ProfileRepository,
    private readonly accounts: AccountRepository,
  ) {}

  /** From Church Admin, on the servant's own profile. Runs in the request's unit of work. */
  async createCode(
    accountId: string,
    clientApp: string,
    profileId: string,
    tenantId: string,
    now = new Date(),
  ): Promise<{ code: string; expiresAt: Date }> {
    const link = await this.profiles.findLink(accountId, profileId);
    if (clientApp !== CHURCH_ADMIN_APP || link?.role !== 'self') {
      throw new CoreError('forbidden', 'Only the owner, from Church Admin, may make a code');
    }
    const code = newClaimCode();
    const expiresAt = new Date(now.getTime() + CLAIM_CODE_MINUTES * 60_000);
    await this.codes.create({
      tenantId,
      profileId,
      codeHash: claimCodeHash(normalizeClaimCode(code)!, this.config.authTokenSecret),
      createdBy: accountId,
      expiresAt,
    });
    return { code, expiresAt };
  }

  /** From the makhdoum app: the code links this account to the profile as "self". */
  async claim(
    accountId: string,
    clientApp: string,
    ip: string,
    input: { opId: string; code: string },
    now = new Date(),
  ): Promise<{ profileId: string }> {
    if (clientApp === CHURCH_ADMIN_APP) {
      throw new CoreError('forbidden', 'Church Admin already opens this profile');
    }
    this.limiter.consume(`claim:ip:${ip}`, CLAIMS_PER_IP_PER_HOUR, HOUR_MS);
    this.limiter.consume(`claim:account:${accountId}`, CLAIMS_PER_ACCOUNT_PER_HOUR, HOUR_MS);
    const invalid = () =>
      new CoreError('validation_failed', 'The code is wrong, used or expired', {
        fields: [{ field: 'code', problems: ['code is wrong, used or expired'] }],
      });

    const normalized = normalizeClaimCode(input.code);
    if (!normalized) throw invalid();
    const hash = claimCodeHash(normalized, this.config.authTokenSecret);
    const found = await this.uow.run({ accountId }, () => this.codes.findByHash(hash));
    if (!found) throw invalid();
    if (found.usedAt) {
      // The same claim again (same account and op_id) returns its first answer.
      if (found.usedBy === accountId && found.usedOpId === input.opId) {
        return { profileId: found.profileId };
      }
      throw invalid();
    }
    if (found.expiresAt.getTime() <= now.getTime()) throw invalid();

    const scope = { accountId, tenantId: found.tenantId, profileId: found.profileId };
    await this.uow.run(scope, async () => {
      if (!(await this.codes.use(found.id, accountId, input.opId, now))) throw invalid();
      await this.accounts.addLink(accountId, found.tenantId, found.profileId, 'self');
    });
    return { profileId: found.profileId };
  }
}
