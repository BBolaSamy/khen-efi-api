import { Grant, mayFollow, PRIEST_PERMISSIONS, Target } from './follow';

const classGrant = (over: Partial<Grant> = {}): Grant => ({
  scope: 'cohort',
  cohortIds: new Set(['class-4a']),
  gender: null,
  studyYear: null,
  permissions: ['view', 'set_rule'],
  ...over,
});
const makhdoum = (over: Partial<Target> = {}): Target => ({
  gender: 'male',
  studyYear: 4,
  memberOf: ['class-4a'],
  servesIn: [],
  ...over,
});

describe('mayFollow', () => {
  it('a class servant views and sets the rule of the members of his class', () => {
    expect(mayFollow([classGrant()], makhdoum(), 'view')).toBe(true);
    expect(mayFollow([classGrant()], makhdoum(), 'set_rule')).toBe(true);
  });

  it('nobody outside the class, and no permission that was not given', () => {
    expect(mayFollow([classGrant()], makhdoum({ memberOf: ['class-5b'] }), 'view')).toBe(false);
    expect(mayFollow([classGrant({ permissions: ['view'] })], makhdoum(), 'set_rule')).toBe(false);
    expect(mayFollow([], makhdoum(), 'view')).toBe(false);
  });

  it('the scope limits by gender and study year', () => {
    const boys = classGrant({ gender: 'male' });
    expect(mayFollow([boys], makhdoum({ gender: 'female' }), 'view')).toBe(false);
    const year5 = classGrant({ studyYear: 5 });
    expect(mayFollow([year5], makhdoum(), 'view')).toBe(false);
    expect(mayFollow([year5], makhdoum({ studyYear: 5 }), 'view')).toBe(true);
  });

  it('a service covers the classes under it (the service carries them in cohortIds)', () => {
    const service = classGrant({ cohortIds: new Set(['service-primary', 'class-4a', 'class-5b']) });
    expect(mayFollow([service], makhdoum({ memberOf: ['class-5b'] }), 'view')).toBe(true);
  });

  it("follow_servants views the service's servants, never sets their rule", () => {
    const leader = classGrant({ permissions: ['follow_servants'] });
    const servant = makhdoum({ memberOf: [], servesIn: ['class-4a'] });
    expect(mayFollow([leader], servant, 'view')).toBe(true);
    expect(mayFollow([leader], servant, 'set_rule')).toBe(false);
    // Without the permission, a servant of the cohort is not followed.
    expect(mayFollow([classGrant()], servant, 'view')).toBe(false);
    // follow_servants alone does not open the makhdoumeen.
    expect(mayFollow([leader], makhdoum(), 'view')).toBe(false);
  });

  it('the priest views and sets the rule of everyone in the church', () => {
    const priest: Grant = {
      scope: 'tenant',
      cohortIds: new Set(),
      gender: null,
      studyYear: null,
      permissions: PRIEST_PERMISSIONS,
    };
    const anyone = makhdoum({ memberOf: [], servesIn: [] });
    expect(mayFollow([priest], anyone, 'view')).toBe(true);
    expect(mayFollow([priest], anyone, 'set_rule')).toBe(true);
  });
});
