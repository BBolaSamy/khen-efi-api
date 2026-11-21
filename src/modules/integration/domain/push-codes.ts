/**
 * The `code` of a push in Church Admin for each Core notification kind. The app opens a
 * screen by code; an unknown code opens the notifications list.
 */
const CODES: Record<string, string> = {
  level_up: 'coreLevelUp',
  medal: 'coreMedal',
  rule_changed: 'coreRuleChanged',
};

export function pushCodeFor(kind: string): string {
  return CODES[kind] ?? 'coreNotification';
}
