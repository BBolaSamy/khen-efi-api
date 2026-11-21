import { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import request from 'supertest';

/** supertest against an initialised Nest app. */
export function http(app: INestApplication) {
  return request(app.getHttpServer() as Server);
}
