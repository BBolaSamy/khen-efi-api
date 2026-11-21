import { Writable } from 'node:stream';
import { RequestContext } from '../context/request-context';
import { createLogger } from './logger';

function capture() {
  const lines: Record<string, unknown>[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, done) {
      lines.push(JSON.parse(chunk.toString()) as Record<string, unknown>);
      done();
    },
  });
  return { lines, log: createLogger('info', stream) };
}

describe('logger', () => {
  it('writes one JSON object per line with request, account and profile ids when known', () => {
    const { lines, log } = capture();
    RequestContext.run(
      { origin: 'http', requestId: 'req_1', scope: { accountId: 'acc_1', profileId: 'pro_1' } },
      () => log.info('hello'),
    );
    expect(lines[0]).toMatchObject({
      level: 'info',
      msg: 'hello',
      request_id: 'req_1',
      account_id: 'acc_1',
      profile_id: 'pro_1',
    });
  });

  it('omits ids that are not known', () => {
    const { lines, log } = capture();
    log.info('outside');
    expect(lines[0]).not.toHaveProperty('request_id');
    expect(lines[0]).not.toHaveProperty('profile_id');
  });

  it('never writes tokens, phones or names', () => {
    const { lines, log } = capture();
    log.info(
      {
        token: 'eyJ.secret',
        headers: { authorization: 'Bearer eyJ.secret' },
        person: { name: 'مينا', phone: '+201000000000', display_name: 'مينا عادل' },
        refresh_token: 'r1',
      },
      'sensitive',
    );
    const text = JSON.stringify(lines[0]);
    expect(text).not.toMatch(/eyJ|مينا|\+2010|r1"/);
    expect(text).toContain('[redacted]');
  });

  it('never writes push tokens, claim codes, typed names, PINs, emails or the server key', () => {
    const { lines, log } = capture();
    log.info(
      {
        body: { push_token: 'fcm-SECRET', code: 'ABCD-EF23', pin: '4321', confirm: 'مينا' },
        request: { typed_name: 'مينا عادل', email: 'x@example.test', birth_date: '2015-03-14' },
        headers: { 'x-integration-key': 'KEY-SECRET', cookie: 'c=SECRET' },
      },
      'sensitive',
    );
    const text = JSON.stringify(lines[0]);
    expect(text).not.toMatch(/SECRET|ABCD-EF23|4321|مينا|example\.test|2015-03-14/);
  });
});
