import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { normalizePhone, phoneHmac } from '../domain/normalize';

/** Phones are only ever kept as an HMAC with PHONE_HMAC_KEY (design section 7). */
@Injectable()
export class PhoneHasher {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  /** The HMAC of a phone in any written form; null when it is not a valid mobile number. */
  hash(raw: string): string | null {
    const normalized = normalizePhone(raw);
    return normalized ? phoneHmac(normalized, this.config.phoneHmacKey) : null;
  }
}
