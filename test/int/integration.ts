import { INestApplication } from '@nestjs/common';
import { http } from './http';

/** The church Church Admin's server key speaks for in tests (test/int/env.ts). */
export const CHURCH_ID = process.env.INTEGRATION_TENANT_ID!;
export const INTEGRATION_KEY = process.env.INTEGRATION_API_KEY!;

/** A PUT on /v1/integration/... with the server key. */
export function integrationPut(app: INestApplication, path: string, body: object) {
  return http(app)
    .put(`/v1/integration/${path}`)
    .set('X-Integration-Key', INTEGRATION_KEY)
    .send(body);
}

/** A person record as Church Admin sends it, with invented data. */
export function personBody(over: Record<string, unknown> = {}) {
  return {
    name: 'مينا عادل فهيم',
    gender: 'male',
    birth_date: '2015-03-14',
    study_year: 4,
    family_ref: 'fam-1',
    phones: { self: [], father: ['01012345678'], mother: ['+201112345678'] },
    updated_at: '2026-11-21T09:00:00Z',
    ...over,
  };
}
