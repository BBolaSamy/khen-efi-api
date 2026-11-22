import type { IdentityService } from '../../identity';
import { pushFor, PushMessage } from '../domain/push';
import type { PushTransport } from '../infra/push-transport';
import { PushSender } from './push-sender';

function setup(tokenCount: number, dead: string[] = []) {
  const tokens = Array.from({ length: tokenCount }, (_, i) => `token-${i}`);
  const devices = {
    deviceTokensForProfile: jest.fn().mockResolvedValue(tokens),
    removeDeviceTokens: jest.fn().mockResolvedValue(dead.length),
  };
  const sent: { tokens: string[]; message: PushMessage }[] = [];
  const transport: PushTransport = {
    send: (batch, message) => {
      sent.push({ tokens: batch, message });
      return Promise.resolve({ deadTokens: batch.filter((t) => dead.includes(t)) });
    },
  };
  const sender = new PushSender(devices as unknown as IdentityService, transport);
  return { sender, devices, sent };
}

describe('PushSender', () => {
  const message = pushFor('profile-1', 'medal', 'مينا', 'مبروك الميدالية');

  it('reaches every device of the profile, in batches of 500', async () => {
    const { sender, sent } = setup(1001);
    await expect(sender.sendToProfile('profile-1', message)).resolves.toBe(1001);
    expect(sent.map((s) => s.tokens.length)).toEqual([500, 500, 1]);
  });

  it('carries the profile id so a tap opens the app on that profile', () => {
    expect(message.data).toEqual({ profile_id: 'profile-1', kind: 'medal' });
  });

  it('forgets the tokens FCM reports as dead', async () => {
    const { sender, devices } = setup(3, ['token-1']);
    await sender.sendToProfile('profile-1', message);
    expect(devices.removeDeviceTokens).toHaveBeenCalledWith(['token-1']);
  });

  it('sends nothing when the profile has no device', async () => {
    const { sender, sent } = setup(0);
    await expect(sender.sendToProfile('profile-1', message)).resolves.toBe(0);
    expect(sent).toEqual([]);
  });
});
