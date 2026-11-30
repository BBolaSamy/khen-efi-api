import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Endpoint, ENDPOINTS, EndpointKey } from './catalog';

export interface Recorded {
  key: EndpointKey;
  example: string;
  request: { method: string; path: string; headers: Record<string, string>; body?: unknown };
  response: { status: number; headers: Record<string, string>; body: unknown };
}

export interface CallOptions {
  example: string;
  params?: Record<string, string>;
  body?: unknown;
  headers?: Record<string, string>;
  /** Overrides the client's own token; null sends none. */
  bearer?: string | null;
  /** A binary body (the profile photo) instead of JSON. */
  raw?: { contentType: string; bytes: Uint8Array };
}

// Response bodies are untyped JSON in tests, as with supertest.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface Reply<T = any> {
  status: number;
  body: T;
  headers: Headers;
}

const recorded: Recorded[] = [];
const TOKEN_KEYS = new Set([
  'access_token',
  'refresh_token',
  'id_token',
  'idToken',
  'refreshToken',
  'token',
]);

/** Tokens never go into the docs: keep the first characters only. */
function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        TOKEN_KEYS.has(k) && typeof v === 'string' ? `${v.slice(0, 12)}…(example)` : redact(v),
      ]),
    );
  }
  return value;
}

function fillPath(path: string, params: Record<string, string> = {}): string {
  // A parameter is a whole path segment (/:name) or a query value (=:name), never the
  // ":signUp" of a Google API path.
  return path.replace(/([/=]):([a-z_]+)/g, (_, before: string, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`missing path parameter ${name}`);
    return `${before}${encodeURIComponent(value)}`;
  });
}

/** A client of the running service, as the apps call it: real HTTP, real tokens. */
export class E2eClient {
  bearer?: string;

  constructor(
    private readonly apiUrl: string,
    private readonly emulatorUrl: string,
  ) {}

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async call<T = any>(key: EndpointKey, options: CallOptions): Promise<Reply<T>> {
    const endpoint: Endpoint = ENDPOINTS[key];
    const base = endpoint.target === 'api' ? this.apiUrl : this.emulatorUrl;
    const path = fillPath(endpoint.path, options.params);
    const headers: Record<string, string> = { Accept: 'application/json', ...options.headers };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.raw) headers['Content-Type'] = options.raw.contentType;
    const token = options.bearer === undefined ? this.bearer : options.bearer;
    if (endpoint.auth && token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${base}${path}`, {
      method: endpoint.method,
      headers,
      body: options.raw
        ? Buffer.from(options.raw.bytes)
        : options.body === undefined
          ? undefined
          : JSON.stringify(options.body),
    });
    // An image (the photo) is recorded by its size, not its bytes.
    const isJson = (res.headers.get('content-type') ?? '').includes('json');
    const raw = isJson ? await res.text() : null;
    const size = isJson ? 0 : (await res.arrayBuffer()).byteLength;
    const body = (raw ? JSON.parse(raw) : isJson || size === 0 ? null : `<${size} bytes>`) as T;

    const kept: Record<string, string> = {};
    for (const name of ['content-type', 'etag', 'x-request-id', 'cache-control']) {
      const value = res.headers.get(name);
      if (value) kept[name] = value;
    }
    recorded.push({
      key,
      example: options.example,
      request: {
        method: endpoint.method,
        path,
        headers: Object.fromEntries(
          Object.entries(headers).map(([k, v]) =>
            k === 'Authorization'
              ? [k, `Bearer {{${endpoint.bearerVariable ?? 'access_token'}}}`]
              : k === 'X-Integration-Key'
                ? [k, '{{integration_key}}']
                : [k, v],
          ),
        ),
        body: options.raw
          ? `<${options.raw.contentType}, ${options.raw.bytes.length} bytes>`
          : redact(options.body),
      },
      response: { status: res.status, headers: kept, body: redact(body) },
    });
    return { status: res.status, body, headers: res.headers };
  }
}

/** Writes every recorded call for `npm run postman`. */
export function writeExamples(file: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    `${JSON.stringify({ note: 'Recorded by npm run test:e2e. Do not edit.', examples: recorded }, null, 2)}\n`,
  );
}
