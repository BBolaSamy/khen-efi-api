import { Inject, Injectable } from '@nestjs/common';
import { App, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, type MulticastMessage } from 'firebase-admin/messaging';
import { APP_CONFIG, AppConfig } from '../../../platform/config/config';
import { logger } from '../../../platform/logging/logger';
import { deadTokens, PushMessage } from '../domain/push';

export interface PushTransport {
  /** Sends one message to up to 500 tokens; returns the tokens FCM says are dead. */
  send(tokens: string[], message: PushMessage): Promise<{ deadTokens: string[] }>;
}

export const PUSH_TRANSPORT = Symbol('PUSH_TRANSPORT');

/** The Android channel the makhdoum app creates for notifications (its `defaultChannelId`). */
export const ANDROID_CHANNEL = 'default';

/**
 * What FCM receives for a message, the same for every device it goes to. iOS plays a sound
 * only when `aps.sound` names one; on Android the channel decides it.
 */
export function fcmPayload(message: PushMessage): Omit<MulticastMessage, 'tokens'> {
  return {
    notification: { title: message.title, body: message.body },
    data: message.data,
    // Anything the user should see goes high priority, so Doze does not hold it.
    android: {
      priority: 'high',
      notification: { tag: message.data.profile_id, channelId: ANDROID_CHANNEL },
    },
    apns: {
      headers: { 'apns-priority': '10' },
      payload: { aps: { 'thread-id': message.data.profile_id, sound: 'default' } },
    },
  };
}

/** FCM with the makhdoum project's service account. */
export class FcmTransport implements PushTransport {
  private readonly app: App;

  constructor(serviceAccountJson: string) {
    const name = 'core-fcm';
    this.app =
      getApps().find((a) => a.name === name) ??
      initializeApp({ credential: cert(JSON.parse(serviceAccountJson) as object) }, name);
  }

  async send(tokens: string[], message: PushMessage): Promise<{ deadTokens: string[] }> {
    const result = await getMessaging(this.app).sendEachForMulticast({
      tokens,
      ...fcmPayload(message),
    });
    const dead = deadTokens(tokens, result.responses);
    if (result.failureCount > dead.length) {
      const errors = result.responses.flatMap((r) =>
        r.error ? [`${r.error.code}: ${r.error.message}`] : [],
      );
      logger.warn(
        {
          kind: message.data.kind,
          profile_id: message.data.profile_id,
          devices_kept: result.failureCount - dead.length,
          fcm_errors: [...new Set(errors)],
        },
        'push not delivered to some devices; their tokens are kept',
      );
    }
    return { deadTokens: dead };
  }
}

/** Local and tests: nothing leaves the machine. */
export class SkippedTransport implements PushTransport {
  send(tokens: string[], message: PushMessage): Promise<{ deadTokens: string[] }> {
    logger.info(
      { devices: tokens.length, kind: message.data.kind, profile_id: message.data.profile_id },
      'push skipped: FCM_SERVICE_ACCOUNT_JSON is not set',
    );
    return Promise.resolve({ deadTokens: [] });
  }
}

@Injectable()
export class PushTransportFactory {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  create(): PushTransport {
    return this.config.fcmServiceAccountJson
      ? new FcmTransport(this.config.fcmServiceAccountJson)
      : new SkippedTransport();
  }
}
