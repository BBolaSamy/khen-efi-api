import { Injectable } from '@nestjs/common';
import { CoreError } from '../../../platform/errors/core-error';
import { cairoToday } from '../../../platform/time/day';
import {
  FactsInput,
  imageTypeOf,
  nextFacts,
  PHOTO_MAX_BYTES,
  ProfileFacts,
} from '../domain/profile-facts';
import { ProfileFactsRepository } from '../infra/profile-facts.repository';

export interface FactsView extends ProfileFacts {
  /** When the photo last changed, for the app's cache; null without a photo. */
  photoUpdatedAt: Date | null;
}

/**
 * Photo, deacon, married and marriage date (S-087, design section 7): set by the profile's
 * owner from the app, in the profile's own transaction. Nobody else reads the photo.
 */
@Injectable()
export class ProfileFactsService {
  constructor(private readonly repo: ProfileFactsRepository) {}

  async read(profileId: string): Promise<FactsView> {
    const f = await this.repo.facts(profileId);
    if (!f) throw new CoreError('not_found', 'Unknown profile');
    return {
      deacon: f.deacon,
      married: f.married,
      marriageDate: f.marriageDate,
      photoUpdatedAt: f.photoAt,
    };
  }

  /** Absent fields keep their value; the same request again changes nothing. */
  async set(profileId: string, input: FactsInput, now = new Date()): Promise<FactsView> {
    const before = await this.read(profileId);
    const { facts, problems } = nextFacts(before, input, cairoToday(now));
    if (problems.length > 0) {
      throw new CoreError('validation_failed', 'A field is invalid', { fields: problems });
    }
    await this.repo.setFacts(profileId, facts);
    return { ...facts, photoUpdatedAt: before.photoUpdatedAt };
  }

  /** A JPEG, PNG or WebP of at most 300 KB; its bytes must be what its type says. */
  async setPhoto(tenantId: string, profileId: string, contentType: string, body: unknown) {
    const bytes = Buffer.isBuffer(body) ? body : null;
    if (!bytes || bytes.length === 0) {
      throw new CoreError('validation_failed', 'Send the image as the request body', {
        fields: [{ field: 'body', problems: ['the body must be a JPEG, PNG or WebP image'] }],
      });
    }
    if (bytes.length > PHOTO_MAX_BYTES) {
      throw new CoreError('validation_failed', 'The photo is too large', {
        fields: [
          { field: 'body', problems: [`the photo must be at most ${PHOTO_MAX_BYTES} bytes`] },
        ],
      });
    }
    const kind = imageTypeOf(bytes);
    if (!kind || kind !== contentType.split(';')[0]?.trim()) {
      throw new CoreError('validation_failed', 'Not a JPEG, PNG or WebP image', {
        fields: [
          { field: 'body', problems: ['the body must be the image its Content-Type names'] },
        ],
      });
    }
    const updatedAt = await this.repo.savePhoto(tenantId, profileId, kind, bytes);
    return { contentType: kind, size: bytes.length, updatedAt };
  }

  async photo(profileId: string) {
    const p = await this.repo.photo(profileId);
    if (!p) throw new CoreError('not_found', 'No photo');
    return p;
  }

  deletePhoto(profileId: string): Promise<void> {
    return this.repo.deletePhoto(profileId);
  }
}
