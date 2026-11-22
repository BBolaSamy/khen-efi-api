import { Inject, Injectable } from '@nestjs/common';
import { logger } from '../../../platform/logging/logger';
import { IdentityService } from '../../identity';
import { batches, PushMessage } from '../domain/push';
import { PUSH_TRANSPORT, PushTransport } from '../infra/push-transport';

/** Sends a push to every device of every account linked to a profile. */
@Injectable()
export class PushSender {
  constructor(
    private readonly identity: IdentityService,
    @Inject(PUSH_TRANSPORT) private readonly transport: PushTransport,
  ) {}

  /** Returns how many devices it was sent to. Dead tokens are forgotten. */
  async sendToProfile(profileId: string, message: PushMessage): Promise<number> {
    const tokens = await this.identity.deviceTokensForProfile(profileId);
    let dead: string[] = [];
    for (const batch of batches(tokens)) {
      const result = await this.transport.send(batch, message);
      dead = dead.concat(result.deadTokens);
    }
    if (dead.length > 0) {
      await this.identity.removeDeviceTokens(dead);
      logger.info({ profile_id: profileId, removed: dead.length }, 'dead push tokens removed');
    }
    return tokens.length;
  }
}
