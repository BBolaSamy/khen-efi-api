import type { Day } from '../../../platform/time/day';

export const PHONE_RELATIONS = ['self', 'father', 'mother'] as const;
export type PhoneRelation = (typeof PHONE_RELATIONS)[number];

/** A person as Church Admin sends it (design section 12). The address is never kept. */
export interface PersonRecord {
  personRef: string;
  name: string;
  gender: 'male' | 'female' | null;
  birthDate: Day | null;
  studyYear: number | null;
  familyRef: string | null;
  /** Numbers as written in Church Admin; only their HMAC is stored. */
  phones: Record<PhoneRelation, string[]>;
  deleted: boolean;
}

/** One of each (relation, HMAC); numbers that are not valid mobiles are dropped. */
export function phoneHashes(
  phones: Record<PhoneRelation, string[]>,
  hash: (raw: string) => string | null,
): { relation: PhoneRelation; phoneHash: string }[] {
  const seen = new Set<string>();
  const out: { relation: PhoneRelation; phoneHash: string }[] = [];
  for (const relation of PHONE_RELATIONS) {
    for (const raw of phones[relation]) {
      const phoneHash = hash(raw);
      const key = `${relation}:${phoneHash}`;
      if (phoneHash === null || seen.has(key)) continue;
      seen.add(key);
      out.push({ relation, phoneHash });
    }
  }
  return out;
}
