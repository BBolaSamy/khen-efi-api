import { parseDefinition, ProgramDefinition } from './definition';

function sampleDefinition(): ProgramDefinition {
  return {
    items: [
      { key: 'prayer_prime', type: 'check', target: 1, core: true },
      { key: 'bible', type: 'count', target: 2, core: true },
      { key: 'metanoia', type: 'count', target: 12, core: false },
    ],
    levels: { count: 2, parts_per_level: 3, days_per_part: 120, names: ['أ', 'ب'] },
    tree: {
      stages: [
        { stage: 1, name: 'seed', from_complete_days: 0 },
        { stage: 2, name: 'sprout', from_complete_days: 10 },
      ],
      fruit_after_streak: 7,
    },
    streak: { counted_items: ['prayer_prime', 'bible'], milestones: { first: [5, 15], every: 10 } },
  };
}

describe('parseDefinition', () => {
  it('accepts a complete definition', () => {
    expect(parseDefinition(sampleDefinition())).toEqual(sampleDefinition());
  });

  it.each<[string, (d: ProgramDefinition) => void, RegExp]>([
    ['no items', (d) => (d.items = []), /non-empty/],
    ['a duplicate item', (d) => d.items.push({ ...d.items[0]! }), /duplicate/],
    ['a check with target 2', (d) => (d.items[0]!.target = 2), /target 1/],
    ['no core item', (d) => d.items.forEach((i) => (i.core = false)), /core/],
    ['a level without a name', (d) => d.levels.names.pop(), /one name per level/],
    ['falling tree thresholds', (d) => (d.tree.stages[1]!.from_complete_days = 0), /rise/],
    ['a streak on an unknown item', (d) => d.streak.counted_items.push('x'), /unknown x/],
    ['no milestone step', (d) => (d.streak.milestones.every = 0), /milestones/],
  ])('refuses %s', (_label, breakIt, message) => {
    const d = sampleDefinition();
    breakIt(d);
    expect(() => parseDefinition(d)).toThrow(message);
  });
});
