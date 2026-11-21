import { isNewer, stageForStudyYear } from './sync';

describe('stageForStudyYear', () => {
  it.each([
    [1, 'primary'],
    [6, 'primary'],
    [7, 'prep'],
    [9, 'prep'],
    [10, 'secondary'],
    [12, 'secondary'],
    [13, 'university'],
    [18, 'university'],
  ])('year %i opens %s', (year, stage) => {
    expect(stageForStudyYear(year)).toBe(stage);
  });

  it.each([null, 0, 19, -1, 2.5])('year %p opens no stage', (year) => {
    expect(stageForStudyYear(year)).toBeNull();
  });
});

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
