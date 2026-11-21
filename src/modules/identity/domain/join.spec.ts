import { decideJoin } from './join';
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
