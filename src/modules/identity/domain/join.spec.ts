import { decideJoin, writtenOpensExisting } from './join';
import type { Candidate, MatchResult } from './matching';

const candidate: Candidate = {
  personRef: '5512',
  name: 'مينا عادل فهيم',
  birthDate: '2015-03-14',
  phoneHashes: ['h'],
};
const result = (tier: MatchResult['tier']): MatchResult => ({
  tier,
  candidate: tier === 'weak' ? null : candidate,
  candidates: tier === 'weak' ? [] : [candidate],
});
const empty = { linked: false, hasData: false };

describe('decideJoin', () => {
  it('weak is not found, medium waits for the servant', () => {
    expect(decideJoin(result('weak'), null)).toBe('not_found');
    expect(decideJoin(result('medium'), empty)).toBe('pending');
  });

  it('high links an empty profile nobody opens at once, provisionally', () => {
    expect(decideJoin(result('high'), empty)).toBe('provisional');
  });

  it('high on a profile with data or another account waits for approval', () => {
    expect(decideJoin(result('high'), { linked: false, hasData: true })).toBe('pending');
    expect(decideJoin(result('high'), { linked: true, hasData: false })).toBe('pending');
  });
});

describe('writtenOpensExisting (a profile written from the class link opens at once)', () => {
  it('continues the person Church Admin holds on a high match nobody opens yet', () => {
    expect(writtenOpensExisting(result('high'), empty)).toBe(true);
  });

  it('opens a new profile on anything weaker, or when no one matched', () => {
    expect(writtenOpensExisting(result('medium'), empty)).toBe(false);
    expect(writtenOpensExisting(result('weak'), null)).toBe(false);
  });

  it('never opens a profile someone else opens, or one with data, on an unverified number', () => {
    expect(writtenOpensExisting(result('high'), { linked: true, hasData: false })).toBe(false);
    expect(writtenOpensExisting(result('high'), { linked: false, hasData: true })).toBe(false);
  });

  it('opens a new profile when twins make it a question', () => {
    expect(writtenOpensExisting({ ...result('high'), question: ['مارك', 'مينا'] }, empty)).toBe(
      false,
    );
  });
});
