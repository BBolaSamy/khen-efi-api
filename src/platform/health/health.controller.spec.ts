import { HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import type { AppConfig } from '../config/config';
import { HealthController } from './health.controller';
import type { HealthService } from './health.service';

describe('HealthController', () => {
  const config = { version: '1.2.3' } as AppConfig;

  function controllerWith(databaseUp: boolean): HealthController {
    const service = { databaseIsUp: jest.fn().mockResolvedValue(databaseUp) };
    return new HealthController(service as unknown as HealthService, config);
  }

  it('answers ok with the version when the database answers', async () => {
    const res = { status: jest.fn() } as unknown as Response;
    await expect(controllerWith(true).check(res)).resolves.toEqual({
      status: 'ok',
      version: '1.2.3',
      database: 'up',
    });
    expect(res.status).not.toHaveBeenCalled();
  });

  it('answers 503 when the database is down', async () => {
    const res = { status: jest.fn() } as unknown as Response;
    const body = await controllerWith(false).check(res);
    expect(res.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(body.database).toBe('down');
  });
});
