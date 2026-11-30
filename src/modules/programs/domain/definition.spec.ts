import { parseDefinition, ProgramDefinition } from './definition';
import { TREE_V5 } from './tree-rules';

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
        { stage: 1, name: 'seed', part: 1, parts: 1, from_complete_days: 1, endures_days: 7 },
        { stage: 2, name: 'sprout', part: 1, parts: 1, from_complete_days: 3, endures_days: 5 },
      ],
      thirst_levels: 15,
      fruit_after_streak: 0,
      branch_every_complete_days: 0,
      thirsty_after_missed_days: 1,
      dies_after_missed_days: 8,
    },
    streak: { counted_items: ['prayer_prime', 'bible'], milestones: { first: [5, 15], every: 10 } },
    notifications: { medal: 'مبروك!' },
    reminders: { communion_days: 7, confession_days: 30 },
    points: { mark: 1, complete_day: 2, finished_book: 10 },
  };
}

describe('parseDefinition', () => {
  it("reads a version 1 to 4 tree (the six assumed stages) as the owner's tree of version 5", () => {
    const v4 = sampleDefinition() as unknown as { tree: Record<string, unknown> };
    v4.tree = {
      stages: [{ stage: 1, name: 'seed', from_complete_days: 0 }],
      fruit_after_streak: 7,
    };
    const tree = parseDefinition(v4).tree;
    expect(tree.stages).toEqual(TREE_V5.stages);
    expect(tree.thirst_levels).toBe(15);
  });

  it("has the thirty stages of the owner's table", () => {
    const { stages } = TREE_V5;
    expect(stages).toHaveLength(30);
    expect(stages[0]).toEqual({
      stage: 1,
      name: 'seed',
      part: 1,
      parts: 2,
      from_complete_days: 1,
      endures_days: 7,
    });
    expect(stages[5]).toMatchObject({
      name: 'seedling',
      part: 1,
      parts: 3,
      from_complete_days: 10,
      endures_days: 6,
    });
    expect(stages[8]).toMatchObject({
      name: 'young_tree',
      from_complete_days: 25,
      endures_days: 5,
    });
    expect(stages[11]).toMatchObject({
      name: 'leafy_tree',
      part: 1,
      parts: 4,
      from_complete_days: 50,
      endures_days: 4,
    });
    expect(stages[20]).toMatchObject({ name: 'fruiting_tree', from_complete_days: 208 });
    expect(stages[29]).toEqual({
      stage: 30,
      name: 'perennial_tree',
      part: 5,
      parts: 5,
      from_complete_days: 730,
      endures_days: 4,
    });
  });

  it("works out the contract's older tree fields from the stages", () => {
    expect(parseDefinition(sampleDefinition()).tree).toMatchObject({
      fruit_after_streak: 0,
      branch_every_complete_days: 0,
      thirsty_after_missed_days: 1,
      dies_after_missed_days: 8,
    });
  });

  it('accepts a complete definition', () => {
    const parsed = parseDefinition(sampleDefinition());
    expect(parsed.notifications).toEqual({ medal: 'مبروك!' });
    expect(parsed.reminders).toEqual({ communion_days: 7, confession_days: 30 });
  });

  it('takes the design point values when a version has none, and refuses negative ones', () => {
    const d = sampleDefinition() as Partial<ReturnType<typeof sampleDefinition>>;
    delete d.points;
    expect(parseDefinition(d).points).toEqual({ mark: 1, complete_day: 2, finished_book: 10 });
    const custom = sampleDefinition();
    custom.points = { mark: 2, complete_day: 0, finished_book: 5 };
    expect(parseDefinition(custom).points).toEqual({ mark: 2, complete_day: 0, finished_book: 5 });
    custom.points = { mark: -1, complete_day: 2, finished_book: 10 };
    expect(() => parseDefinition(custom)).toThrow(/points/);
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
    ['falling tree thresholds', (d) => (d.tree.stages[1]!.from_complete_days = 1), /rise/],
    ['a first stage after day 1', (d) => (d.tree.stages[0]!.from_complete_days = 2), /starts at 1/],
    [
      'a stage with no days without water',
      (d) => (d.tree.stages[1]!.endures_days = 0),
      /endures_days/,
    ],
    ['one thirst level', (d) => (d.tree.thirst_levels = 1), /thirst_levels/],
    ['a streak on an unknown item', (d) => d.streak.counted_items.push('x'), /unknown x/],
    ['no milestone step', (d) => (d.streak.milestones.every = 0), /milestones/],
  ])('refuses %s', (_label, breakIt, message) => {
    const d = sampleDefinition();
    breakIt(d);
    expect(() => parseDefinition(d)).toThrow(message);
  });
});
