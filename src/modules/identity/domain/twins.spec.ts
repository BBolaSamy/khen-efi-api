import type { Candidate, TypedEntry } from './matching';
import { areTwins, matchWithTwins } from './twins';

const FATHER = 'hmac-father';
/** Invented twins: same birth date, father's number, father's and grandfather's names. */
const mark: Candidate = {
  personRef: 't-1',
  name: 'مارك عادل جرجس',
  birthDate: '2016-05-10',
  phoneHashes: [FATHER],
};
const marco: Candidate = {
  personRef: 't-2',
  name: 'ماركو عادل جرجس',
  birthDate: '2016-05-10',
  phoneHashes: [FATHER],
};
const mina: Candidate = { ...mark, personRef: 't-3', name: 'مينا عادل جرجس' };
const entry = (name: string): TypedEntry => ({ name, birthDate: '2016-05-10', phoneHash: FATHER });

describe('twins', () => {
  it('are recognised by birth date, a shared number, father and grandfather', () => {
    expect(areTwins([mark, mina])).toBe(true);
    expect(areTwins([mark, { ...mina, birthDate: '2016-05-11' }])).toBe(false);
    expect(areTwins([mark, { ...mina, name: 'مينا سامح جرجس' }])).toBe(false);
    expect(areTwins([mark, { ...mina, phoneHashes: ['other'] }])).toBe(false);
  });

  it('case 1: an exact first name links that twin', () => {
    const r = matchWithTwins(entry('مينا عادل جرجس'), [mark, mina]);
    expect(r).toMatchObject({ tier: 'high', twin: false, question: null });
    expect(r.candidate?.personRef).toBe('t-3');
  });

  it('case 2: a near first name close to one twin only links it, flagged twin', () => {
    const r = matchWithTwins(entry('مبنا عادل جرجس'), [mark, mina]); // one letter off "مينا"
    expect(r).toMatchObject({ tier: 'high', twin: true, question: null });
    expect(r.candidate?.personRef).toBe('t-3');
  });

  it('case 3: a first name close to both asks which one, with the two first names only', () => {
    const ask = matchWithTwins(entry('مارقس عادل جرجس'), [
      { ...mark, name: 'ماركس عادل جرجس' },
      { ...marco, name: 'مارقص عادل جرجس' },
    ]);
    expect(ask).toMatchObject({ tier: 'medium', candidate: null, twin: true });
    expect(ask.question).toEqual(['ماركس', 'مارقص']);
  });

  it('two records with the same first name are never asked about: the servant decides', () => {
    const same = [mark, { ...mark, personRef: 't-9' }];
    const r = matchWithTwins(entry('مارك عادل جرجس'), same);
    expect(r).toMatchObject({ tier: 'medium', candidate: null, question: null });
    const near = matchWithTwins(entry('مارق عادل جرجس'), same);
    expect(near.question).toBeNull();
  });

  it('the answer to the question links the chosen twin', () => {
    const twins = [
      { ...mark, name: 'ماركس عادل جرجس' },
      { ...marco, name: 'مارقص عادل جرجس' },
    ];
    const r = matchWithTwins(entry('مارقس عادل جرجس'), twins, 'مارقص');
    expect(r.candidate?.personRef).toBe('t-2');
    expect(r.question).toBeNull();
  });

  it('case 4 (one twin already linked) is the sibling suggestion: one candidate is no twin case', () => {
    const r = matchWithTwins(entry('مارك عادل جرجس'), [mark]);
    expect(r).toMatchObject({ tier: 'high', twin: false, question: null });
  });
});
