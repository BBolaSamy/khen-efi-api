import { FeatureRule, featureOn, onForServices, resolveFeatures, versionAtLeast } from './resolve';

const rule = (over: Partial<FeatureRule>): FeatureRule => ({
  scope: 'church',
  scopeRef: '',
  key: 'notebook',
  enabled: true,
  own: false,
  ...over,
});
const DEFAULTS = [
  rule({}),
  rule({ key: 'competitions', enabled: false }),
  rule({ scope: 'stage', scopeRef: 'servant', key: 'competitions', enabled: false }),
];
const prep = { stage: 'prep', serviceIds: ['svc-prep'] };

describe('resolveFeatures', () => {
  it('the defaults: the notebook for everyone, nothing else', () => {
    expect(resolveFeatures(['notebook', 'competitions'], DEFAULTS, prep)).toEqual(['notebook']);
  });

  it('the church level: a church turns a feature on for everyone', () => {
    const rules = [...DEFAULTS, rule({ key: 'competitions', own: true })];
    expect(featureOn('competitions', rules, prep)).toBe(true);
  });

  it('the stage beats the church', () => {
    const rules = [...DEFAULTS, rule({ key: 'competitions', own: true })];
    expect(featureOn('competitions', rules, { stage: 'servant', serviceIds: [] })).toBe(false);
    const ownStage = [
      ...rules,
      rule({ scope: 'stage', scopeRef: 'servant', key: 'competitions', own: true }),
    ];
    expect(featureOn('competitions', ownStage, { stage: 'servant', serviceIds: [] })).toBe(true);
  });

  it('the service beats the stage and the church', () => {
    const rules = [
      ...DEFAULTS,
      rule({ scope: 'stage', scopeRef: 'prep', key: 'competitions', enabled: false, own: true }),
      rule({ scope: 'service', scopeRef: 'svc-prep', key: 'competitions', own: true }),
    ];
    expect(featureOn('competitions', rules, prep)).toBe(true);
    expect(featureOn('competitions', rules, { stage: 'prep', serviceIds: ['svc-other'] })).toBe(
      false,
    );
    const off = [
      ...DEFAULTS,
      rule({ scope: 'service', scopeRef: 'svc-prep', enabled: false, own: true }),
    ];
    expect(featureOn('notebook', off, prep)).toBe(false);
  });

  it('a feature nobody set is off', () => {
    expect(featureOn('unknown', DEFAULTS, prep)).toBe(false);
  });

  it('compares app versions part by part', () => {
    expect(versionAtLeast('1.10.0', '1.4.0')).toBe(true);
    expect(versionAtLeast('1.4.0', '1.10.0')).toBe(false);
    expect(versionAtLeast(null, '1.0.0')).toBe(false);
    expect(versionAtLeast(null, null)).toBe(true);
    expect(versionAtLeast('2.0.0', '2.0.0')).toBe(true);
  });
});

describe('onForServices: a Church Admin screen of a feature', () => {
  const STAGES = ['primary', 'prep', 'servant'];
  const library = (over: Partial<FeatureRule>) => rule({ key: 'library', ...over });

  it('follows the church level when nothing more specific is set', () => {
    expect(onForServices('library', [library({})], STAGES, ['svc-prep'])).toBe(true);
    const off = [library({}), library({ enabled: false, own: true })];
    expect(onForServices('library', off, STAGES, ['svc-prep'])).toBe(false);
    expect(onForServices('library', off, STAGES, null)).toBe(false);
  });

  it('is on when one of his services or a makhdoum stage turns it on', () => {
    const off = library({ enabled: false, own: true });
    const service = library({ scope: 'service', scopeRef: 'svc-prep', own: true });
    expect(onForServices('library', [off, service], STAGES, ['svc-prep'])).toBe(true);
    expect(onForServices('library', [off, service], STAGES, ['svc-sec'])).toBe(false);
    expect(onForServices('library', [off, service], STAGES, null)).toBe(true);
    const stage = library({ scope: 'stage', scopeRef: 'prep', own: true });
    expect(onForServices('library', [off, stage], STAGES, [])).toBe(true);
  });

  it("never counts the servants' own stage", () => {
    const off = library({ enabled: false, own: true });
    const servant = library({ scope: 'stage', scopeRef: 'servant', own: true });
    expect(onForServices('library', [off, servant], STAGES, null)).toBe(false);
  });
});
