import { Injectable } from '@nestjs/common';
import { Db } from '../../../platform/database/db';

export interface ProfileContact {
  phone: string | null;
  fatherPhone: string | null;
  motherPhone: string | null;
}

/**
 * profile_contact: the numbers a person wrote when joining from a class link (S-080). Unlike
 * Church Admin's numbers (HMAC only, person_phone), these are kept as written, because the
 * owner allowed the servant to see them (27 November 2026). Row-level security.
 */
@Injectable()
export class ProfileContactRepository {
  constructor(private readonly db: Db) {}

  async save(tenantId: string, profileId: string, contact: ProfileContact): Promise<void> {
    await this.db.client.profileContact.upsert({
      where: { profileId },
      update: contact,
      create: { tenantId, profileId, ...contact },
    });
  }

  /**
   * What a servant may see to reach the person (owner, 27 November 2026, optional fields): the
   * birth date, from Church Admin or the person's form, and the numbers the person wrote.
   */
  async card(profileId: string): Promise<(ProfileContact & { birthDate: Date | null }) | null> {
    const row = await this.db.client.profile.findUnique({
      where: { id: profileId },
      select: {
        birthDate: true,
        contact: { select: { phone: true, fatherPhone: true, motherPhone: true } },
      },
    });
    if (!row) return null;
    return {
      birthDate: row.birthDate,
      phone: row.contact?.phone ?? null,
      fatherPhone: row.contact?.fatherPhone ?? null,
      motherPhone: row.contact?.motherPhone ?? null,
    };
  }

  async find(profileId: string): Promise<ProfileContact | null> {
    return this.db.client.profileContact.findUnique({
      where: { profileId },
      select: { phone: true, fatherPhone: true, motherPhone: true },
    });
  }
}
