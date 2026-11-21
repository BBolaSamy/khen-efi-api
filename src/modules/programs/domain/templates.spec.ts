import { DEFAULT_TEMPLATES, deniedWords, DENY_LIST, fill, render } from './templates';

describe('notification texts', () => {
  it("start with the profile owner's first name", () => {
    expect(render('مينا', DEFAULT_TEMPLATES.medal)).toBe('مينا، مبروك! كسبت ميدالية جديدة');
  });

  it('fill their placeholders', () => {
    expect(render('مريم', DEFAULT_TEMPLATES.level_up, { level: 2, part: 1 })).toBe(
      'مريم، مبروك! وصلت المستوى 2، الجزء 1',
    );
    expect(fill('{count} ميداليات {unknown}', { count: 3 })).toBe('3 ميداليات {unknown}');
  });

  it('never use a word of blame or loss', () => {
    for (const [kind, text] of Object.entries(DEFAULT_TEMPLATES)) {
      expect({ kind, denied: deniedWords(text) }).toEqual({ kind, denied: [] });
    }
  });

  it('the deny list catches what it lists', () => {
    expect(deniedWords('للأسف شجرتك ماتت')).toEqual(['للأسف', 'ماتت']);
    expect(DENY_LIST.length).toBeGreaterThan(10);
  });
});
