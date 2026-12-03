const mockSend = jest.fn();
jest.mock('firebase-admin/app', () => ({
  cert: jest.fn(() => ({})),
  getApps: jest.fn(() => []),
  initializeApp: jest.fn(() => ({ name: 'core-fcm' })),
}));
jest.mock('firebase-admin/messaging', () => ({
  getMessaging: () => ({ sendEachForMulticast: mockSend }),
}));

import { KIND_NAMES } from '../domain/kinds';
import { pushFor } from '../domain/push';
import { fcmPayload, FcmTransport } from './push-transport';

type Outcome = { success: boolean; error?: { code: string; message: string } };

describe('fcmPayload', () => {
  it.each(KIND_NAMES)('%s sounds on iPhone and lands in the app’s channel on Android', (kind) => {
    const payload = fcmPayload(pushFor('profile-1', kind, 'مينا', 'مينا، كمل يا بطل'));
    expect(payload.apns).toEqual({
      headers: { 'apns-priority': '10' },
      payload: { aps: { 'thread-id': 'profile-1', sound: 'default' } },
    });
    expect(payload.android).toEqual({
      priority: 'high',
      notification: { tag: 'profile-1', channelId: 'default' },
    });
    expect(payload.notification).toEqual({ title: 'مينا', body: 'مينا، كمل يا بطل' });
  });
});

describe('FcmTransport', () => {
  const transport = new FcmTransport('{}');
  const tokens = ['token-0', 'token-1', 'token-2'];
  const message = pushFor('profile-1', 'encouragement', 'مينا', 'مينا، كمل يا بطل — بيشوي سمير', {
    servant_name: 'بيشوي سمير',
    inbox_item_id: 'item-1',
  });
  const fcmAnswers = (responses: Outcome[]) =>
    mockSend.mockResolvedValueOnce({
      responses,
      successCount: responses.filter((r) => r.success).length,
      failureCount: responses.filter((r) => !r.success).length,
    });
  const refused = (code: string, text: string): Outcome => ({
    success: false,
    error: { code, message: text },
  });

  beforeEach(() => mockSend.mockReset());

  it('keeps the family’s devices when FCM refuses the message itself', async () => {
    fcmAnswers(
      tokens.map(() =>
        refused('messaging/invalid-argument', 'Request contains an invalid argument.'),
      ),
    );
    await expect(transport.send(tokens, message)).resolves.toEqual({ deadTokens: [] });
  });

  it('reports the tokens FCM says are dead, and only those', async () => {
    fcmAnswers([
      { success: true },
      refused('messaging/registration-token-not-registered', 'Requested entity was not found.'),
      refused(
        'messaging/invalid-argument',
        'The registration token is not a valid FCM registration token',
      ),
    ]);
    await expect(transport.send(tokens, message)).resolves.toEqual({
      deadTokens: ['token-1', 'token-2'],
    });
  });

  it('sends the data as built, with no key FCM reserves, and a sound on iPhone', async () => {
    fcmAnswers(tokens.map(() => ({ success: true })));
    await transport.send(tokens, message);
    const sent = mockSend.mock.calls[0]![0] as {
      tokens: string[];
      data: Record<string, string>;
      apns: { payload: { aps: { sound?: string } } };
    };
    expect(sent.tokens).toEqual(tokens);
    expect(sent.apns.payload.aps.sound).toBe('default');
    expect(sent.data).toEqual({
      servant_name: 'بيشوي سمير',
      inbox_item_id: 'item-1',
      profile_id: 'profile-1',
      kind: 'encouragement',
    });
  });
});
