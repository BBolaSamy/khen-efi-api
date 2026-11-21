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
      branch_every_complete_days: 30,
      thirsty_after_missed_days: 1,
      dies_after_missed_days: 7,
    },
    streak: { counted_items: ['prayer_prime', 'bible'], milestones: { first: [5, 15], every: 10 } },
    notifications: { medal: 'مبروك!' },
    reminders: { communion_days: 7, confession_days: 30 },
  };
}

describe('parseDefinition', () => {
  it('reads a version 1 tree, published without the version 2 thresholds, with their values', () => {
    const v1 = sampleDefinition() as unknown as { tree: Record<string, unknown> };
    delete v1.tree.branch_every_complete_days;
    delete v1.tree.thirsty_after_missed_days;
    delete v1.tree.dies_after_missed_days;
    expect(parseDefinition(v1).tree).toMatchObject({
      branch_every_complete_days: 30,
      thirsty_after_missed_days: 1,
      dies_after_missed_days: 7,
    });
  });

  it('refuses a tree that dies before it is thirsty', () => {
    const d = sampleDefinition();
    d.tree.dies_after_missed_days = 1;
    expect(() => parseDefinition(d)).toThrow(/thirsty before it dies/);
  });

  it('accepts a complete definition', () => {
    const parsed = parseDefinition(sampleDefinition());
    expect(parsed.notifications).toEqual({ medal: 'مبروك!' });
    expect(parsed.reminders).toEqual({ communion_days: 7, confession_days: 30 });
  });

  it('refuses an empty template', () => {
    const d = sampleDefinition();
    d.notifications = { medal: '  ' };
    expect(() => parseDefinition(d)).toThrow(/empty template/);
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
