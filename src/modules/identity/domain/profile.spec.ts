import { DEFAULT_FACET, mergeFacets, stageForStudyYear } from './profile';

describe('mergeFacets', () => {
  it('starts from the notebook-only default', () => {
    expect(mergeFacets(DEFAULT_FACET, [])).toEqual({
      stage: null,
      programId: null,
      features: ['notebook'],
    });
  });

  it('takes what each facet provides and never overwrites with null', () => {
    expect(
      mergeFacets(DEFAULT_FACET, [
        { stage: 'prep', programId: 'p1' },
        { stage: null, features: ['notebook', 'competitions'] },
      ]),
    ).toEqual({ stage: 'prep', programId: 'p1', features: ['notebook', 'competitions'] });
  });
});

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
