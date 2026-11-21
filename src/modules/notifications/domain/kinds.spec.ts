import { effectivePrefs, isKind, KIND_NAMES } from './kinds';

describe('notification preferences', () => {
  it('turns every kind on by default, at its default time', () => {
    const prefs = effectivePrefs([]);
    expect(prefs.map((p) => p.kind)).toEqual(KIND_NAMES);
    expect(prefs.every((p) => p.enabled)).toBe(true);
    expect(prefs.find((p) => p.kind === 'tree_reminder')?.time).toBe('20:00');
    expect(prefs.find((p) => p.kind === 'medal')?.time).toBeNull();
  });

  it("keeps the profile's choices", () => {
    const prefs = effectivePrefs([
      { kind: 'tree_reminder', enabled: true, time: '21:00' },
      { kind: 'medal', enabled: false, time: null },
    ]);
    expect(prefs.find((p) => p.kind === 'tree_reminder')).toEqual({
      kind: 'tree_reminder',
      enabled: true,
      time: '21:00',
    });
    expect(prefs.find((p) => p.kind === 'medal')?.enabled).toBe(false);
  });

  it('knows its kinds', () => {
    expect(isKind('medal')).toBe(true);
    expect(isKind('spam')).toBe(false);
  });
});
