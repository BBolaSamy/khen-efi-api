import { boardName, periodRange, rank, score } from './leaderboard';

describe('the points board', () => {
  it('runs from the last Nayrouz, or from the 1st of the month', () => {
    expect(periodRange('year', '2026-11-30')).toEqual({ from: '2026-09-11', to: '2026-11-30' });
    expect(periodRange('year', '2027-03-01')).toEqual({ from: '2026-09-11', to: '2027-03-01' });
    // 2028 is a leap year, so the Nayrouz of 2027 is on the 12th.
    expect(periodRange('year', '2027-09-12')).toEqual({ from: '2027-09-12', to: '2027-09-12' });
    expect(periodRange('year', '2027-09-11')).toEqual({ from: '2026-09-11', to: '2027-09-11' });
    expect(periodRange('month', '2026-11-30')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });

  it('counts a mark, a complete day and a book by the version values', () => {
    expect(
      score(
        { itemsDone: 10, completeDays: 3, books: 1 },
        { mark: 1, complete_day: 2, finished_book: 10 },
      ),
    ).toEqual({
      itemsDone: 10,
      completeDays: 3,
      books: 1,
      itemsPoints: 10,
      completeDaysPoints: 6,
      booksPoints: 10,
      points: 26,
    });
  });

  it('shares a place between equal points', () => {
    const rows = rank([
      { name: 'مينا', points: 5 },
      { name: 'كيرلس', points: 9 },
      { name: 'مريم', points: 5 },
      { name: 'بولا', points: 1 },
    ]);
    expect(rows.map((r) => [r.name, r.rank])).toEqual([
      ['كيرلس', 1],
      ['مريم', 2],
      ['مينا', 2],
      ['بولا', 4],
    ]);
  });

  it('shows the first two names', () => {
    expect(boardName(' مينا  عادل فهيم ')).toBe('مينا عادل');
    expect(boardName('مينا')).toBe('مينا');
  });
});
