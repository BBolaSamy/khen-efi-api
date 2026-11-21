import { LevelConfig, promotion } from './levels';

/** Section 8's values: 8 levels of 3 parts of 120 complete days. */
const config: LevelConfig = { count: 8, parts_per_level: 3, days_per_part: 120 };

describe('promotion', () => {
  it('waits until the part has its complete days', () => {
    expect(promotion({ level: 1, part: 1 }, 119, config)).toBeNull();
  });

  it('moves to the next part at 120 complete days', () => {
    expect(promotion({ level: 1, part: 1 }, 120, config)).toEqual({ level: 1, part: 2 });
    expect(promotion({ level: 3, part: 2 }, 130, config)).toEqual({ level: 3, part: 3 });
  });

  it('moves to the next level after its last part', () => {
    expect(promotion({ level: 1, part: 3 }, 120, config)).toEqual({ level: 2, part: 1 });
  });

  it('stops at the last part of the last level', () => {
    expect(promotion({ level: 8, part: 3 }, 500, config)).toBeNull();
  });

  it('takes its numbers from the program, not from code', () => {
    const small = { count: 2, parts_per_level: 2, days_per_part: 5 };
    expect(promotion({ level: 1, part: 2 }, 5, small)).toEqual({ level: 2, part: 1 });
    expect(promotion({ level: 2, part: 2 }, 5, small)).toBeNull();
  });
});
