import { ulid } from 'ulid';

export const REQUEST_ID_HEADER = 'X-Request-Id';

/** `req_` and a ULID: sortable by time, unique, no meaning to guess. */
export function newRequestId(): string {
  return `req_${ulid()}`;
}
