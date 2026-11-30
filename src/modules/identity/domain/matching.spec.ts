import {
  Candidate,
  evaluateInCohort,
  match,
  matchingNames,
  TypedEntry,
  wordsMatch,
} from './matching';

const PHONE = 'hmac-of-01001234567';
const FATHER_PHONE = 'hmac-of-01111111111';

/** Invented people of one class. */
const mina: Candidate = {
  personRef: 'p-1',
  name: 'مينا عادل جرجس حنا',
  birthDate: '2015-03-14',
  phoneHashes: [FATHER_PHONE, PHONE],
};
const bola: Candidate = {
  personRef: 'p-2',
  name: 'بولا سمير ميخائيل',
  birthDate: '2014-08-01',
  phoneHashes: ['hmac-other'],
};

const typed = (over: Partial<TypedEntry> = {}): TypedEntry => ({
  name: 'مينا عادل جرجس',
  birthDate: '2015-03-14',
  phoneHash: PHONE,
  ...over,
});

describe('words', () => {
  it('match when equal after normalization, or one letter off in a long word', () => {
    expect(wordsMatch('جرجس', 'جرجس')).toBe(true);
    expect(wordsMatch('ميخائيل', 'ميخاييل')).toBe(true); // one different letter
    expect(wordsMatch('جرجس', 'جرسج')).toBe(true); // two swapped letters
  });

  it('must be equal under four letters, and differ by at most one letter or one swap', () => {
    expect(wordsMatch('حنا', 'حنى')).toBe(false);
    expect(wordsMatch('عادل', 'عامر')).toBe(false); // two different letters
    expect(wordsMatch('ميخائيل', 'ميخائيلل')).toBe(false); // different length
  });

  it('compares names word by word in order: child, father, grandfather', () => {
    expect(matchingNames('مينا عادل جرجس', 'مينا عادل جرجس حنا')).toBe(3);
    expect(matchingNames('عادل مينا جرجس', 'مينا عادل جرجس')).toBe(1); // order matters
    expect(matchingNames('مينا عادل', 'مينا عادل جرجس')).toBe(2);
  });
});

describe('tiers (design section 7)', () => {
  it('high: phone, birth date and the names match, one candidate', () => {
    expect(match(typed(), [mina, bola])).toEqual({
      tier: 'high',
      candidate: mina,
      candidates: [mina],
    });
  });

  it("the phone matches the father's or mother's number too", () => {
    expect(match(typed({ phoneHash: FATHER_PHONE }), [mina]).tier).toBe('high');
  });

  it('a misspelt name still matches (one name of three wrong)', () => {
    expect(match(typed({ name: 'مينا عاطف جرجس' }), [mina]).tier).toBe('high');
    expect(match(typed({ name: 'ميناا عادل جرجيس' }), [mina]).tier).toBe('weak');
  });

  it('three names against four count as a match', () => {
    expect(match(typed({ name: 'مينا عادل جرجس' }), [mina]).tier).toBe('high');
    expect(match(typed({ name: 'مينا عادل جرجس حنا' }), [mina]).tier).toBe('high');
  });

  it('medium: phone or birth date with the name', () => {
    expect(match(typed({ birthDate: '2015-04-01' }), [mina])).toMatchObject({
      tier: 'medium',
      candidate: mina,
    });
    expect(match(typed({ phoneHash: 'hmac-unknown' }), [mina]).tier).toBe('medium');
  });

  it('medium: more than one candidate, and the servant chooses', () => {
    const cousin: Candidate = { ...mina, personRef: 'p-3' };
    expect(match(typed(), [mina, cousin])).toEqual({
      tier: 'medium',
      candidate: null,
      candidates: [mina, cousin],
    });
  });

  it('a brother who shares the number but not the birth date does not hold back the typed child', () => {
    // Same father and grandfather, the family's number, another birth date and first name.
    const brother: Candidate = {
      personRef: 'p-4',
      name: 'كيرلس عادل جرجس',
      birthDate: '2010-06-01',
      phoneHashes: [FATHER_PHONE, PHONE],
    };
    expect(match(typed({ phoneHash: FATHER_PHONE }), [brother, mina])).toEqual({
      tier: 'high',
      candidate: mina,
      candidates: [mina],
    });
  });

  it("the name confirms: a sibling's birth date typed by mistake goes to the servant", () => {
    // The guardian types Kirollos with Mina's birth date: Mina is high on the father's and
    // grandfather's names, but only Kirollos carries the typed first name.
    const brother: Candidate = {
      personRef: 'p-4',
      name: 'كيرلس عادل جرجس',
      birthDate: '2010-06-01',
      phoneHashes: [FATHER_PHONE, PHONE],
    };
    expect(match(typed({ name: 'كيرلس عادل جرجس' }), [mina, brother])).toEqual({
      tier: 'medium',
      candidate: null,
      candidates: [mina, brother],
    });
  });

  it('weak: the name alone, or phone and birth date with the wrong name', () => {
    expect(match(typed({ phoneHash: 'x', birthDate: '2000-01-01' }), [mina]).tier).toBe('weak');
    expect(match(typed({ name: 'بيشوي ماجد فهيم' }), [mina])).toEqual({
      tier: 'weak',
      candidate: null,
      candidates: [],
    });
    expect(match(typed(), []).tier).toBe('weak');
  });
});

describe('inside a class invite', () => {
  it('a matching name raises the tier one step', () => {
    // Birth date only, with the name: medium outside, high inside the class.
    const birthOnly = typed({ phoneHash: 'hmac-unknown' });
    expect(match(birthOnly, [mina]).tier).toBe('medium');
    expect(match(birthOnly, [mina], evaluateInCohort).tier).toBe('high');
    // Name only: weak outside, medium inside.
    const nameOnly = typed({ phoneHash: 'hmac-unknown', birthDate: '2015-04-01' });
    expect(match(nameOnly, [mina]).tier).toBe('weak');
    expect(match(nameOnly, [mina], evaluateInCohort).tier).toBe('medium');
  });

  it('a name that does not match raises nothing', () => {
    const other = typed({ name: 'بيشوي ماجد فهيم', phoneHash: 'hmac-unknown' });
    expect(match(other, [mina], evaluateInCohort).tier).toBe('weak');
  });
});
