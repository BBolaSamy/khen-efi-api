import { comparePage, isNewer } from './sync';

describe('isNewer', () => {
  const t = new Date('2026-11-21T10:00:00Z');
  it('accepts the first record and a newer one', () => {
    expect(isNewer(t, null)).toBe(true);
    expect(isNewer(new Date('2026-11-21T10:00:01Z'), t)).toBe(true);
  });
  it('ignores a repeat and an older record', () => {
    expect(isNewer(new Date(t), t)).toBe(false);
    expect(isNewer(new Date('2026-11-20T10:00:00Z'), t)).toBe(false);
  });
});

describe('comparePage', () => {
  const t = (s: string) => new Date(`2026-11-21T${s}:00Z`);
  it('finds missing and stale refs, and accepts equal or newer ones', () => {
    const accepted = new Map([
      ['a', t('09:00')],
      ['b', t('09:00')],
      ['c', t('10:00')],
    ]);
    const sent = [
      { ref: 'a', updatedAt: t('09:00') }, // same
      { ref: 'b', updatedAt: t('11:00') }, // newer in Church Admin: stale here
      { ref: 'c', updatedAt: t('09:00') }, // older in Church Admin: fine
      { ref: 'd', updatedAt: t('09:00') }, // never arrived
    ];
    expect(comparePage(sent, accepted)).toEqual({ missing: ['d'], stale: ['b'] });
  });
});
