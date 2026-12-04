import { deadTokens, isReservedDataKey, pushFor } from './push';

const TOKEN_FAULT = 'The registration token is not a valid FCM registration token';
const MESSAGE_FAULT = 'Invalid data payload key: from';

const failed = (code: string, message = '') => ({ success: false, error: { code, message } });
const sent = { success: true };

describe('pushFor', () => {
  it('never carries a key FCM reserves, whatever the kind adds', () => {
    const message = pushFor('profile-1', 'encouragement', 'مينا', 'كمل يا بطل', {
      from: 'بيشوي سمير حنا',
      message_type: 'x',
      google_sent_time: '1',
      'google.c.a.e': '1',
      gcm_notification: 'x',
      'gcm.n.e': '1',
      servant_name: 'بيشوي سمير حنا',
    });
    expect(message.data).toEqual({
      servant_name: 'بيشوي سمير حنا',
      profile_id: 'profile-1',
      kind: 'encouragement',
    });
    expect(Object.keys(message.data).filter(isReservedDataKey)).toEqual([]);
  });

  it('knows the keys FCM reserves', () => {
    for (const key of [
      'from',
      'message_type',
      'google',
      'google.c.fid',
      'gcm',
      'gcm.notification.x',
    ])
      expect(isReservedDataKey(key)).toBe(true);
    for (const key of ['profile_id', 'kind', 'inbox_item_id', 'servant_name', 'medal_keys', 'day'])
      expect(isReservedDataKey(key)).toBe(false);
  });
});

describe('deadTokens', () => {
  const tokens = ['token-0', 'token-1', 'token-2'];

  it('forgets the tokens FCM no longer knows', () => {
    const outcomes = [
      sent,
      failed('messaging/registration-token-not-registered'),
      failed('messaging/invalid-registration-token'),
    ];
    expect(deadTokens(tokens, outcomes)).toEqual(['token-1', 'token-2']);
  });

  it('keeps every token when FCM refuses the message itself', () => {
    const outcomes = tokens.map(() => failed('messaging/invalid-argument', MESSAGE_FAULT));
    expect(deadTokens(tokens, outcomes)).toEqual([]);
  });

  it('forgets a token FCM names as invalid, next to tokens that worked', () => {
    const outcomes = [sent, failed('messaging/invalid-argument', TOKEN_FAULT), sent];
    expect(deadTokens(tokens, outcomes)).toEqual(['token-1']);
  });

  it('keeps a token refused with invalid-argument for anything but the token', () => {
    const outcomes = [sent, failed('messaging/invalid-argument', MESSAGE_FAULT), sent];
    expect(deadTokens(tokens, outcomes)).toEqual([]);
  });

  it('forgets a lone malformed token (what `npm run firebase:check` sends)', () => {
    const outcomes = [failed('messaging/invalid-argument', TOKEN_FAULT)];
    expect(deadTokens(['not-a-real-device-token'], outcomes)).toEqual(['not-a-real-device-token']);
  });

  it('keeps the tokens on a passing failure', () => {
    const outcomes = [
      failed('messaging/internal-error'),
      failed('messaging/server-unavailable'),
      failed('messaging/message-rate-exceeded'),
    ];
    expect(deadTokens(tokens, outcomes)).toEqual([]);
  });
});
