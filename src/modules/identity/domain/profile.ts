/** The five stages of the design (section 1). Each has its own program and skin. */
export const STAGES = ['primary', 'prep', 'secondary', 'university', 'servant'] as const;
export type Stage = (typeof STAGES)[number];

/**
 * The stage a study year opens until a membership in a service says otherwise (S-052).
 * Assumed numbering (docs/assumptions.md): 1-6 primary, 7-9 prep, 10-12 secondary,
 * 13-18 university. Anything else, or none, opens no stage.
 */
export function stageForStudyYear(studyYear: number | null): Stage | null {
  if (studyYear === null || !Number.isInteger(studyYear)) return null;
  if (studyYear >= 1 && studyYear <= 6) return 'primary';
  if (studyYear >= 7 && studyYear <= 9) return 'prep';
  if (studyYear >= 10 && studyYear <= 12) return 'secondary';
  if (studyYear >= 13 && studyYear <= 18) return 'university';
  return null;
}

export type ProfileRole = 'self' | 'guardian';

/** What other modules add to a profile in the picker (stage and program, features). */
export interface ProfileFacet {
  stage: Stage | null;
  programId: string | null;
  features: string[];
}

/** Until the features module exists, every profile has the notebook (design section 10). */
export const DEFAULT_FACET: ProfileFacet = { stage: null, programId: null, features: ['notebook'] };

/** Later facets fill what earlier ones left empty; nothing is overwritten with null. */
export function mergeFacets(base: ProfileFacet, parts: Partial<ProfileFacet>[]): ProfileFacet {
  return parts.reduce<ProfileFacet>(
    (acc, part) => ({
      stage: part.stage ?? acc.stage,
      programId: part.programId ?? acc.programId,
      features: part.features ?? acc.features,
    }),
    base,
  );
}
