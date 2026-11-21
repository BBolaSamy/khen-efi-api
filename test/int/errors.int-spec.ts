import { Body, Controller, Get, INestApplication, Module, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { IsString, IsUUID, MaxLength } from 'class-validator';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/bootstrap';
import { Public } from '../../src/platform/auth/decorators';
import { CoreError } from '../../src/platform/errors/core-error';
import { http } from './http';

class ProbeBody {
  @IsUUID()
  op_id!: string;

  @IsString()
  @MaxLength(5)
  label!: string;
}

/** Test-only endpoints that fail in each way the filter must handle. */
@Public()
@Controller('probe')
class ProbeController {
  @Get('ok') ok() {
    return { ok: true };
  }
  @Get('known') known(): never {
    throw new CoreError('feature_disabled', undefined, { feature: 'tree' });
  }
  @Get('crash') crash(): never {
    throw new Error('internal detail at /srv/secret.ts:42');
  }
  @Post('validate') validate(@Body() body: ProbeBody) {
    return body;
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

const REQUEST_ID = /^req_[0-9A-HJKMNP-TV-Z]{26}$/;

describe('S-005 errors and request id', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, ProbeModule],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  });
  afterAll(() => app.close());

  it('gives every request its own id in X-Request-Id', async () => {
    const a = await http(app).get('/probe/ok').expect(200);
    const b = await http(app).get('/probe/ok').expect(200);
    expect(a.headers['x-request-id']).toMatch(REQUEST_ID);
    expect(b.headers['x-request-id']).not.toBe(a.headers['x-request-id']);
  });

  it('returns a known error in the contract shape with the same request id', async () => {
    const res = await http(app).get('/probe/known').expect(403);
    expect(res.body).toEqual({
      error: {
        code: 'feature_disabled',
        message: 'The feature is off for this profile',
        details: { feature: 'tree' },
      },
      request_id: res.headers['x-request-id'],
    });
  });

  it('returns validation_failed naming each wrong field', async () => {
    const res = await http(app)
      .post('/probe/validate')
      .send({ op_id: 'not-a-uuid', label: 'too long', extra: 1 })
      .expect(422);
    expect(res.body.error.code).toBe('validation_failed');
    const fields = (res.body.error.details.fields as { field: string }[]).map((f) => f.field);
    expect(fields.sort()).toEqual(['extra', 'label', 'op_id']);
  });

  it('accepts a valid body', async () => {
    const body = { op_id: '0193a000-0000-7000-8000-000000000001', label: 'ok' };
    await http(app).post('/probe/validate').send(body).expect(201, body);
  });

  it('turns an unknown exception into internal_error with no stack or detail', async () => {
    const res = await http(app).get('/probe/crash').expect(500);
    expect(res.body.error).toEqual({
      code: 'internal_error',
      message: 'Something went wrong on our side',
      details: {},
    });
    expect(JSON.stringify(res.body)).not.toMatch(/secret|stack|\.ts/);
  });

  it('returns not_found for an unknown route', async () => {
    const res = await http(app).get('/v1/nothing-here').expect(404);
    expect(res.body.error.code).toBe('not_found');
    expect(res.body.request_id).toBe(res.headers['x-request-id']);
  });

  it('returns bad_request for malformed JSON', async () => {
    const res = await http(app)
      .post('/probe/validate')
      .set('Content-Type', 'application/json')
      .send('{"op_id": ')
      .expect(400);
    expect(res.body.error.code).toBe('bad_request');
  });
});
