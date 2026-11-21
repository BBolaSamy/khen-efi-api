/**
 * Who may follow whom (design section 9). Pure: the service loads the grants of the follower
 * and the facts of the target, and asks here.
 */
export const PERMISSIONS = ['view', 'set_rule', 'follow_servants'] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** What a follower may do on a target profile. */
export type Action = 'view' | 'set_rule';

export interface Grant {
  scope: 'cohort' | 'tenant';
  /** The assigned cohort and every active cohort under it (empty for the tenant scope). */
  cohortIds: ReadonlySet<string>;
  gender: 'male' | 'female' | null;
  studyYear: number | null;
  permissions: readonly Permission[];
}

export interface Target {
  gender: string | null;
  studyYear: number | null;
  /** Cohorts the target is a member of (as a makhdoum). */
  memberOf: readonly string[];
  /** Cohorts the target serves in (has a servant's assignment on). */
  servesIn: readonly string[];
}

/** The priest's role: view and set the rule of every servant and makhdoum of the church. */
export const PRIEST_PERMISSIONS: readonly Permission[] = ['view', 'set_rule'];

function inScope(grant: Grant, cohorts: readonly string[]): boolean {
  return cohorts.some((id) => grant.cohortIds.has(id));
}

/** The member matches the assignment's scope (boys, girls, study year). */
function matchesFilters(grant: Grant, target: Target): boolean {
  if (grant.gender !== null && target.gender !== grant.gender) return false;
  if (grant.studyYear !== null && target.studyYear !== grant.studyYear) return false;
  return true;
}

export function grantAllows(grant: Grant, target: Target, action: Action): boolean {
  if (grant.scope === 'tenant') return grant.permissions.includes(action);
  // A makhdoum in the cohort, within the assignment's scope.
  if (
    grant.permissions.includes(action) &&
    inScope(grant, target.memberOf) &&
    matchesFilters(grant, target)
  ) {
    return true;
  }
  // "Follow servants' notebooks" is viewing only: the service leader sets nobody's rule.
  return (
    action === 'view' &&
    grant.permissions.includes('follow_servants') &&
    inScope(grant, target.servesIn)
  );
}

export function mayFollow(grants: readonly Grant[], target: Target, action: Action): boolean {
  return grants.some((g) => grantAllows(g, target, action));
}
