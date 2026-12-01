import { decodeCursor, encodeCursor } from './cursor';

describe('the people list cursor (S-102)', () => {
  const id = '01937000-0000-7000-8000-000000000123';

  it('round-trips an Arabic name and an id', () => {
    const c = encodeCursor({ name: 'مريم عادل فهيم', profileId: id });
    expect(c).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(c)).toEqual({ name: 'مريم عادل فهيم', profileId: id });
  });

  it('refuses anything it did not make', () => {
    expect(decodeCursor('not-a-cursor')).toBeNull();
    expect(decodeCursor(Buffer.from('["x","not-a-uuid"]').toString('base64url'))).toBeNull();
    expect(decodeCursor(Buffer.from('{"a":1}').toString('base64url'))).toBeNull();
  });
});
