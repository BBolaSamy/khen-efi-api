/** A pure rule: no NestJS, no Prisma, no I/O. Real rules (streak, tree, level) live like this. */
export function greeting(name: string): string {
  const trimmed = name.trim();
  return trimmed.length === 0 ? 'Peace be with you' : `Peace be with you, ${trimmed}`;
}
