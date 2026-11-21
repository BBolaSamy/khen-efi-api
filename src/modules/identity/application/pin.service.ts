import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { RateLimiter } from '../../../platform/rate-limit/rate-limiter';
import { Inject, Injectable } from '@nestjs/common';
import { DataScope } from '../../../platform/context/request-context';
import { UnitOfWork } from '../../../platform/database/unit-of-work';
import { CoreError } from '../../../platform/errors/core-error';
import {
  FREE_TRIES,
  hashPin,
  isValidPin,
  lockSeconds,
  UNLOCK_MINUTES,
  verifyPin,
} from '../domain/pin';
import { ProfileRepository } from '../infra/profile.repository';
import { UnlockRepository } from '../infra/unlock.repository';

type UnlockOutcome = { ok: true; unlockedUntil: Date | null } | { ok: false; error: CoreError };

/**
 * An optional PIN per profile, so a teenager keeps the profile private from others on the
 * same phone, guardians included (design section 7). Only its hash is stored.
 */
@Injectable()
export class PinService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly profiles: ProfileRepository,
    private readonly unlocks: UnlockRepository,
    private readonly limiter: RateLimiter,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * Sets or removes the PIN. The caller already opened the profile (unlocked, if it had one),
   * stays unlocked, and every other session must unlock again.
   */
  async setPin(
    profileId: string,
    sessionId: string,
    pin: string | null,
    now = new Date(),
  ): Promise<{ pinProtected: boolean }> {
    if (pin !== null && !isValidPin(pin)) {
      throw new CoreError('validation_failed', 'A PIN is 4 to 6 digits', {
        fields: [{ field: 'pin', problems: ['pin must be 4 to 6 digits'] }],
      });
    }
    await this.profiles.setPin(profileId, pin === null ? null : hashPin(pin));
    await this.unlocks.forget(profileId, pin === null ? undefined : sessionId);
    if (pin !== null) await this.unlocks.unlock(sessionId, profileId, this.unlockExpiry(now));
    return { pinProtected: pin !== null };
  }

  /**
   * Opens a PIN-protected profile for this session. Its own unit of work, so a wrong try is
   * counted even though the caller receives an error.
   */
  async unlock(
    scope: DataScope & { profileId: string },
    sessionId: string,
    pin: string,
    now = new Date(),
    ip = 'unknown',
  ): Promise<{ unlockedUntil: Date | null }> {
    // Beyond the profile's own growing lock: many profiles tried from one address (S-076).
    this.limiter.consume(
      `unlock:ip:${ip}`,
      this.config.rateLimits.unlock_per_ip_per_minute,
      60_000,
    );
    const outcome = await this.uow.run(scope, async (): Promise<UnlockOutcome> => {
      const state = await this.profiles.pinState(scope.profileId);
      if (state.pinHash === null) return { ok: true, unlockedUntil: null };
      if (state.lockedUntil && state.lockedUntil > now) {
        return { ok: false, error: this.lockedError(state.lockedUntil, now) };
      }
      if (verifyPin(pin, state.pinHash)) {
        await this.profiles.recordPinTry(scope.profileId, 0, null);
        const until = this.unlockExpiry(now);
        await this.unlocks.unlock(sessionId, scope.profileId, until);
        return { ok: true, unlockedUntil: until };
      }
      const failures = state.failures + 1;
      const seconds = lockSeconds(failures);
      const lockedUntil = seconds > 0 ? new Date(now.getTime() + seconds * 1000) : null;
      await this.profiles.recordPinTry(scope.profileId, failures, lockedUntil);
      return {
        ok: false,
        error: lockedUntil
          ? this.lockedError(lockedUntil, now)
          : new CoreError('forbidden', 'Wrong PIN', {
              tries_before_lock: Math.max(FREE_TRIES - failures, 0),
            }),
      };
    });
    if (!outcome.ok) throw outcome.error;
    return { unlockedUntil: outcome.unlockedUntil };
  }

  private unlockExpiry(now: Date): Date {
    return new Date(now.getTime() + UNLOCK_MINUTES * 60_000);
  }

  private lockedError(until: Date, now: Date): CoreError {
    return new CoreError('rate_limited', 'Too many wrong PINs: wait before trying again', {
      retry_after_seconds: Math.ceil((until.getTime() - now.getTime()) / 1000),
    });
  }
}
