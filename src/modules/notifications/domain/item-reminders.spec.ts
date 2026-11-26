import { dueItems, effectiveItemReminders, ItemPref } from './item-reminders';

const open = [
  { key: 'prayer_prime', defaultTime: '06:00' },
  { key: 'bible', defaultTime: '21:00' },
  { key: 'metanoia', defaultTime: null },
];

describe('item reminders (design section 13)', () => {
  it('uses the stage time unless the profile chose another or turned it off', () => {
    const prefs = new Map<string, ItemPref>([
      ['bible', { enabled: true, time: '07:00' }],
      ['prayer_prime', { enabled: false, time: null }],
    ]);
    expect(effectiveItemReminders(open, prefs)).toEqual([
      { key: 'prayer_prime', enabled: false, time: '06:00', defaultTime: '06:00' },
      { key: 'bible', enabled: true, time: '07:00', defaultTime: '21:00' },
      { key: 'metanoia', enabled: true, time: null, defaultTime: null },
    ]);
  });

  it('is due only at its hour, only while on, and never without a time', () => {
    expect(dueItems(open, new Map(), '06:00')).toEqual(['prayer_prime']);
    expect(dueItems(open, new Map(), '21:00')).toEqual(['bible']);
    expect(dueItems(open, new Map(), '12:00')).toEqual([]);
    const off = new Map<string, ItemPref>([['prayer_prime', { enabled: false, time: null }]]);
    expect(dueItems(open, off, '06:00')).toEqual([]);
    const set = new Map<string, ItemPref>([['metanoia', { enabled: true, time: '12:00' }]]);
    expect(dueItems(open, set, '12:00')).toEqual(['metanoia']);
  });
});
