/**
 * Notification texts, per stage, in the program version (design section 13). The owner's
 * first name always comes first. E3traf's rule stays: never blame, never speak of loss.
 * These defaults are the placeholders version 3 publishes; the owner provides the real texts.
 */
export const TEMPLATE_KINDS = [
  'tree_reminder',
  'level_up',
  'medal',
  'medals',
  'link',
  'encouragement',
  'rule_changed',
  'level_changed',
  'communion_reminder',
  'confession_reminder',
  'item_reminder',
  'library_book',
  'edit_approved',
  'edit_rejected',
  'fast_weekly',
  'fast_eve',
  'fast_station',
] as const;

export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

export const DEFAULT_TEMPLATES: Record<TemplateKind, string> = {
  tree_reminder: 'شجرتك مستنياك النهارده، يلا نكمل يومنا سوا',
  level_up: 'مبروك! وصلت المستوى {level}، الجزء {part}',
  medal: 'مبروك! كسبت ميدالية جديدة',
  medals: 'مبروك! كسبت {count} ميداليات جديدة النهارده',
  link: 'اتربطت بفصلك، أهلاً بيك معانا',
  encouragement: 'خادمك بيشجعك: كمل يا بطل',
  rule_changed: 'قانونك الروحي اتجدد، شوف قانونك الجديد',
  level_changed: 'مستواك دلوقتي المستوى {level}، الجزء {part}',
  communion_reminder: 'القداس الجاي مستنيك، ربنا يفرح قلبك بالتناول',
  confession_reminder: 'وقت حلو للاعتراف الشهر ده، أب اعترافك مستنيك',
  item_reminder: 'وقت قانونك جه، يلا نكمل سوا',
  library_book: 'في كتاب جديد في المكتبة: {title}',
  edit_approved: 'خادمك وافق على تعديل بياناتك',
  edit_rejected: 'خادمك شاف طلب تعديل بياناتك، كلمه نتفاهم سوا',
  fast_weekly: 'النهارده صوم، ربنا يقوّي صومك',
  fast_eve: 'بكرة يبدأ {fast}، ربنا يبارك صومك',
  fast_station: 'النهارده {station}، ربنا يبارك صومك',
};

/** Words of blame or loss no template may use. Kept in the repository; extend it, never shorten it. */
export const DENY_LIST = [
  'خسرت',
  'هتخسر',
  'خسارة',
  'فشلت',
  'فاشل',
  'مقصر',
  'تقصير',
  'للأسف',
  'عيب',
  'كسلان',
  'ضيعت',
  'ضاع',
  'ماتت',
  'هتموت',
  'زعلان منك',
  'وحش',
];

export function deniedWords(text: string): string[] {
  return DENY_LIST.filter((word) => text.includes(word));
}

/** "{level}" becomes params.level; an unknown placeholder stays visible, never empty. */
export function fill(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    params[key] === undefined ? whole : String(params[key]),
  );
}

/** The final text: the owner's first name, then the filled template. */
export function render(
  firstName: string,
  template: string,
  params: Record<string, string | number> = {},
): string {
  return `${firstName}، ${fill(template, params)}`;
}
