import { RoleFacts, unsafeRoleReason } from './runtime-role';

const safe: RoleFacts = {
  role: 'core_app',
  superuser: false,
  bypassRls: false,
  ownsSchema: false,
  ownedTables: 0,
};

describe('unsafeRoleReason', () => {
  it('accepts a role that owns nothing', () => {
    expect(unsafeRoleReason(safe)).toBeNull();
  });

  it.each([
    [{ superuser: true }, /superuser/],
    [{ bypassRls: true }, /bypasses/],
    [{ ownsSchema: true }, /owns the public schema/],
    [{ ownedTables: 3 }, /owns 3 table/],
  ])('refuses %p', (change, reason) => {
    expect(unsafeRoleReason({ ...safe, ...change })).toMatch(reason);
  });
});
