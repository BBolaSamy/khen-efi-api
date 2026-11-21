import { heartbeatEnvName } from './cairo-cron';

describe('heartbeatEnvName', () => {
  it('derives the variable from the job name', () => {
    expect(heartbeatEnvName('nightly-close')).toBe('HEARTBEAT_URL_NIGHTLY_CLOSE');
    expect(heartbeatEnvName('daily-check')).toBe('HEARTBEAT_URL_DAILY_CHECK');
    expect(heartbeatEnvName('tree.reminder 20:00')).toBe('HEARTBEAT_URL_TREE_REMINDER_20_00');
  });
});
