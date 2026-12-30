/** Test helpers: build changes with only the fields a test cares about. */
import { DEFAULT_ANSWERS } from './risk';
import { HQ_TZ, zonedToUtc, MINUTE } from './time';
import type { Change } from './types';

/** An instant from Eastern wall-clock time: `et('2027-01-16 21:00')`. */
export function et(text: string, tz = HQ_TZ): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(text);
  if (!m) throw new Error(`bad time ${text}`);
  return zonedToUtc({ year: +m[1]!, month: +m[2]!, day: +m[3]!, hour: +m[4]!, minute: +m[5]! }, tz);
}

export function win(start: string, minutes: number) {
  const s = et(start);
  return { start: s, end: s + minutes * MINUTE };
}

let n = 0;
export function mk(over: Partial<Change> = {}): Change {
  n++;
  return {
    id: `T-${n}`,
    title: 'Test change for the board',
    description: 'A change used in a unit test, long enough to pass.',
    type: 'normal',
    systems: ['backup'],
    sites: ['AVL'],
    requester: 'tlindqvist',
    implementer: 'tlindqvist',
    window: win('2027-02-03 19:00', 60),
    answers: { ...DEFAULT_ANSWERS },
    backoutPlan: 'Restore the previous configuration export.',
    testEvidence: 'Tested in staging.',
    status: 'scheduled',
    createdAt: et('2027-01-20 10:00'),
    submittedAt: et('2027-01-20 11:00'),
    approvals: [],
    log: [],
    ...over,
  };
}
