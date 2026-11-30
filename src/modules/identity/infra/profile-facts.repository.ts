import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';
import { dateToDay, dayToDate } from '../../../platform/time/day';
import type { ImageType, ProfileFacts } from '../domain/profile-facts';

/** profile.deacon, married, marriage_date and profile_photo (S-087). The profile's own rows. */
@Injectable()
export class ProfileFactsRepository {
  constructor(private readonly db: Db) {}

  async facts(profileId: string): Promise<(ProfileFacts & { photoAt: Date | null }) | null> {
    const row = await this.db.client.profile.findUnique({
      where: { id: profileId },
      select: {
        deacon: true,
        married: true,
        marriageDate: true,
        photo: { select: { updatedAt: true } },
      },
    });
    if (!row) return null;
    return {
      deacon: row.deacon,
      married: row.married,
      marriageDate: row.marriageDate ? dateToDay(row.marriageDate) : null,
      photoAt: row.photo?.updatedAt ?? null,
    };
  }

  async setFacts(profileId: string, facts: ProfileFacts): Promise<void> {
    await this.db.client.profile.update({
      where: { id: profileId },
      data: {
        deacon: facts.deacon,
        married: facts.married,
        marriageDate: facts.marriageDate ? dayToDate(facts.marriageDate) : null,
      },
    });
  }

  async photo(
    profileId: string,
  ): Promise<{ contentType: string; bytes: Buffer; updatedAt: Date } | null> {
    const row = await this.db.client.profilePhoto.findUnique({ where: { profileId } });
    return row
      ? { contentType: row.contentType, bytes: Buffer.from(row.bytes), updatedAt: row.updatedAt }
      : null;
  }

  async savePhoto(tenantId: string, profileId: string, contentType: ImageType, bytes: Buffer) {
    const row = await this.db.client.profilePhoto.upsert({
      where: { profileId },
      update: { contentType, bytes: new Uint8Array(bytes) },
      create: { tenantId, profileId, contentType, bytes: new Uint8Array(bytes) },
      select: { updatedAt: true },
    });
    return row.updatedAt;
  }

  async deletePhoto(profileId: string): Promise<void> {
    await this.db.client.profilePhoto.deleteMany({ where: { profileId } });
  }

  /** "Delete my data" and account deletion: the photo and the facts go. */
  async clear(profileId: string): Promise<{ photos: number }> {
    const { count } = await this.db.client.profilePhoto.deleteMany({ where: { profileId } });
    await this.db.client.profile.update({
      where: { id: profileId },
      data: { deacon: null, married: null, marriageDate: null },
    });
    return { photos: count };
  }
}
