/** The five stages of the design (section 1). Each has its own program and skin. */
export const STAGES = ['primary', 'prep', 'secondary', 'university', 'servant'] as const;
export type Stage = (typeof STAGES)[number];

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
