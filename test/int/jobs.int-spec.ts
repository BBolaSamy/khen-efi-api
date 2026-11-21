import { INestApplicationContext } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { ConfigModule } from '../../src/platform/config/config.module';
import { DatabaseModule } from '../../src/platform/database/database.module';
import { DAILY_CHECK } from '../../src/platform/jobs/daily-check.job';
import { JobRunner } from '../../src/platform/jobs/job-runner';
import { JobsModule } from '../../src/platform/jobs/jobs.module';
import * as sentry from '../../src/platform/logging/sentry';

/** One "instance" of the service: its own module, its own connection pool. */
async function instance(): Promise<INestApplicationContext> {
  const moduleRef = await Test.createTestingModule({
    imports: [ConfigModule, DatabaseModule, JobsModule],
  }).compile();
  return moduleRef.init();
}

describe('S-008 scheduled jobs in Cairo time', () => {
  let a: INestApplicationContext;
  let b: INestApplicationContext;
  let heartbeats: string[];
  let server: Server;

  beforeAll(async () => {
    [a, b] = await Promise.all([instance(), instance()]);
    heartbeats = [];
    server = createServer((req, res) => {
      heartbeats.push(req.url ?? '');
      res.end('ok');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });

  afterAll(async () => {
    await Promise.all([a.close(), b.close()]);
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    heartbeats.length = 0;
    delete process.env.HEARTBEAT_URL_TEST_JOB;
  });

  const heartbeatUrl = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/ping`;

  it('registers the sample job at 03:00 in Africa/Cairo', () => {
    const job = a.get(SchedulerRegistry).getCronJob(DAILY_CHECK);
    const next = job.nextDate();
    expect(next.zoneName).toBe('Africa/Cairo');
    expect([next.hour, next.minute]).toEqual([3, 0]);
  });

  it('runs a job on one instance only; the second skips while the first holds the lock', async () => {
    let runs = 0;
    const slowJob = async () => {
      runs += 1;
      await new Promise((r) => setTimeout(r, 300));
    };
    const outcomes = await Promise.all([
      a.get(JobRunner).run('test-job', slowJob),
      b.get(JobRunner).run('test-job', slowJob),
    ]);
    expect(outcomes.sort()).toEqual(['done', 'skipped']);
    expect(runs).toBe(1);
  });

  it('releases the lock when the run ends, so the next run happens', async () => {
    await expect(a.get(JobRunner).run('test-job', () => Promise.resolve())).resolves.toBe('done');
    await expect(b.get(JobRunner).run('test-job', () => Promise.resolve())).resolves.toBe('done');
  });

  it('different jobs do not block each other', async () => {
    const wait = () => new Promise<void>((r) => setTimeout(r, 200));
    const outcomes = await Promise.all([
      a.get(JobRunner).run('job-one', wait),
      b.get(JobRunner).run('job-two', wait),
    ]);
    expect(outcomes).toEqual(['done', 'done']);
  });

  it('calls HEARTBEAT_URL_<JOB> after a successful run', async () => {
    process.env.HEARTBEAT_URL_TEST_JOB = heartbeatUrl();
    await a.get(JobRunner).run('test-job', () => Promise.resolve());
    expect(heartbeats).toEqual(['/ping']);
  });

  it('logs a failure with the job name, sends it to Sentry, and sends no heartbeat', async () => {
    process.env.HEARTBEAT_URL_TEST_JOB = heartbeatUrl();
    const capture = jest.spyOn(sentry, 'captureError').mockImplementation(() => undefined);
    const outcome = await a
      .get(JobRunner)
      .run('test-job', () => Promise.reject(new Error('close failed')));
    expect(outcome).toBe('failed');
    expect(capture).toHaveBeenCalledWith(expect.any(Error), { job: 'test-job' });
    expect(heartbeats).toEqual([]);
    capture.mockRestore();
  });
});
