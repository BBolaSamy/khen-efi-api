import { imageTypeOf, nextFacts } from './profile-facts';

const TODAY = '2026-11-30';
const NONE = { deacon: null, married: null, marriageDate: null };

describe('the facts a person sets about themselves', () => {
  it('keeps what is not sent, clears what is sent as null', () => {
    const once = nextFacts(
      NONE,
      { deacon: true, married: true, marriage_date: '2020-05-10' },
      TODAY,
    );
    expect(once).toEqual({
      facts: { deacon: true, married: true, marriageDate: '2020-05-10' },
      problems: [],
    });
    expect(nextFacts(once.facts, { deacon: null }, TODAY).facts).toEqual({
      deacon: null,
      married: true,
      marriageDate: '2020-05-10',
    });
  });

  it('a marriage date needs married, and has passed', () => {
    expect(nextFacts(NONE, { marriage_date: '2020-05-10' }, TODAY).problems[0]?.field).toBe(
      'marriage_date',
    );
    expect(
      nextFacts(NONE, { married: true, marriage_date: '2027-01-01' }, TODAY).problems[0]?.field,
    ).toBe('marriage_date');
    const married = { deacon: null, married: true, marriageDate: '2020-05-10' };
    expect(nextFacts(married, { married: false }, TODAY).facts.marriageDate).toBeNull();
  });

  it('tells JPEG, PNG and WebP by their first bytes, and nothing else', () => {
    expect(imageTypeOf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(imageTypeOf(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(
      'image/png',
    );
    const webp = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ');
    expect(imageTypeOf(webp)).toBe('image/webp');
    expect(imageTypeOf(new TextEncoder().encode('<svg></svg>'))).toBeNull();
    expect(imageTypeOf(new Uint8Array([]))).toBeNull();
  });
});
