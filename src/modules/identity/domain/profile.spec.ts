import { DEFAULT_FACET, mergeFacets } from './profile';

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
