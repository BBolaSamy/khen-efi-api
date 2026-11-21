import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';

/** profile_unlock: which session opened which PIN-protected profile, until when. */
@Injectable()
export class UnlockRepository {
  constructor(private readonly db: Db) {}

  async isUnlocked(sessionId: string, profileId: string, now: Date): Promise<boolean> {
    const row = await this.db.client.profileUnlock.findUnique({
      where: { sessionId_profileId: { sessionId, profileId } },
      select: { expiresAt: true },
    });
    return row !== null && row.expiresAt > now;
  }

  async unlock(sessionId: string, profileId: string, expiresAt: Date): Promise<void> {
    await this.db.client.profileUnlock.upsert({
      where: { sessionId_profileId: { sessionId, profileId } },
      update: { expiresAt },
      create: { sessionId, profileId, expiresAt },
    });
  }

  /** Forgets every unlock of the profile, but the one of `keepSession` if given. */
  async forget(profileId: string, keepSession?: string): Promise<void> {
    await this.db.client.profileUnlock.deleteMany({
      where: { profileId, ...(keepSession ? { NOT: { sessionId: keepSession } } : {}) },
    });
  }
}
