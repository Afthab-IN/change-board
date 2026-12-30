import { describe, expect, it } from 'vitest';
import { blackoutsBetween } from './calendar';
import { describeSpan, detectConflicts, openingHoursOverlap, userImpactOf } from './conflicts';
import { et, mk, win } from './testkit';

const blackouts = blackoutsBetween('2026-01-01', '2027-12-31');

describe('changes against each other', () => {
  it('blocks two changes on the same system at the same time', () => {
    const a = mk({ systems: ['m365'], window: win('2027-01-12 19:00', 120) });
    const b = mk({
      systems: ['m365', 'dns'],
      window: win('2027-01-12 20:00', 120),
      title: 'Rename mailboxes',
    });
    const [c] = detectConflicts(a, [b], []);
    expect(c).toMatchObject({ kind: 'same_system', severity: 'blocker', otherId: b.id, systems: ['m365'] });
    expect(c?.detail).toContain('Microsoft 365 mail and identity');
    expect(c?.detail).toContain('Tue 12 Jan, 20:00 to 21:00 EST');
  });

  it('lets back-to-back windows on the same system through', () => {
    const a = mk({ systems: ['m365'], window: win('2027-01-12 19:00', 60) });
    const b = mk({ systems: ['m365'], window: win('2027-01-12 20:00', 60) });
    expect(detectConflicts(a, [b], [])).toEqual([]);
  });

  it('warns when a system this change depends on is being changed, and explains the chain', () => {
    const billing = mk({ systems: ['billing'], window: win('2027-02-03 19:00', 120) });
    const ehr = mk({ systems: ['ehr'], window: win('2027-02-03 20:00', 120) });
    const [c] = detectConflicts(billing, [ehr], []);
    expect(c).toMatchObject({ kind: 'dependency', severity: 'warning', systems: ['billing', 'ehr'] });
    expect(c?.detail).toMatch(
      /^Billing clearinghouse link depends on EHR interface engine, which depends on ChartWell EHR\./,
    );
  });

  it('warns in the other direction too: changing a system others depend on', () => {
    const fw = mk({ systems: ['fw'], window: win('2027-02-03 19:00', 60) });
    const printers = mk({ systems: ['print'], window: win('2027-02-03 19:30', 60) });
    const [c] = detectConflicts(fw, [printers], []);
    expect(c?.kind).toBe('dependency');
    expect(c?.detail).toMatch(
      /^Printers and label printers depends on Clinic Wi-Fi, which depends on Firewalls and SD-WAN/,
    );
  });

  it('ignores unrelated systems', () => {
    const a = mk({ systems: ['voip'], window: win('2027-02-03 19:00', 60) });
    const b = mk({ systems: ['payroll'], window: win('2027-02-03 19:00', 60) });
    expect(detectConflicts(a, [b], [])).toEqual([]);
  });

  it('ignores drafts, rejected and cancelled changes, and itself', () => {
    const a = mk({ systems: ['m365'], window: win('2027-01-12 19:00', 60) });
    const others = (['draft', 'rejected', 'cancelled'] as const).map((status) =>
      mk({ status, systems: ['m365'], window: win('2027-01-12 19:00', 60) }),
    );
    expect(detectConflicts(a, [...others, a], [])).toEqual([]);
  });

  it('still counts completed changes, so history shows what overlapped', () => {
    const a = mk({ systems: ['m365'], window: win('2026-09-10 19:00', 60) });
    const done = mk({ status: 'completed', systems: ['m365'], window: win('2026-09-10 19:30', 60) });
    expect(detectConflicts(a, [done], [])).toHaveLength(1);
  });
});

describe('blackouts', () => {
  it('blocks a firewall change during month-end billing close because billing depends on the firewall', () => {
    const fw = mk({ systems: ['fw'], sites: ['AVL'], window: win('2026-12-31 20:00', 90) });
    const [c] = detectConflicts(fw, [], blackouts);
    expect(c).toMatchObject({
      kind: 'blackout',
      severity: 'blocker',
      blackoutId: 'BC-2026-12',
      systems: ['fw'],
    });
    expect(c?.detail).toContain('Firewalls and SD-WAN is frozen too, because');
    expect(c?.detail).toContain('Move the window.');
  });

  it('treats a blackout as a warning for an emergency change', () => {
    const fw = mk({
      type: 'emergency',
      systems: ['fw'],
      sites: ['AVL'],
      window: win('2026-12-31 20:00', 90),
    });
    const [c] = detectConflicts(fw, [], blackouts);
    expect(c?.severity).toBe('warning');
    expect(c?.detail).toContain('ECAB');
  });

  it('only blocks the systems a blackout covers', () => {
    const voip = mk({ systems: ['voip'], sites: ['BNE'], window: win('2026-12-31 20:00', 60) });
    expect(detectConflicts(voip, [], blackouts)).toEqual([]);
  });

  it('blocks payroll on the day before payday but not the day before that', () => {
    const on = mk({ systems: ['payroll'], window: win('2027-01-14 18:00', 60) });
    const before = mk({ systems: ['payroll'], window: win('2027-01-13 18:00', 60) });
    expect(detectConflicts(on, [], blackouts).map((c) => c.blackoutId)).toEqual(['PR-2027-01-15']);
    expect(detectConflicts(before, [], blackouts)).toEqual([]);
  });

  it('uses Eastern time for the edges: a Saturday Wi-Fi change at 14:00 is clear of the flu clinic', () => {
    const late = mk({ systems: ['wifi'], sites: ['DUR'], window: win('2027-01-09 14:00', 60) });
    const early = mk({ systems: ['wifi'], sites: ['DUR'], window: win('2027-01-09 13:00', 60) });
    expect(detectConflicts(late, [], blackouts)).toEqual([]);
    expect(detectConflicts(early, [], blackouts).map((c) => c.kind)).toEqual(['blackout']);
  });

  it('blocks everything on a holiday', () => {
    const c = mk({ systems: ['backup'], window: win('2027-01-18 19:00', 60) });
    expect(detectConflicts(c, [], blackouts)[0]?.title).toBe('Martin Luther King Jr. Day');
  });
});

describe('opening hours', () => {
  it('reads opening hours on the local clock: 12:00 UTC is 07:00 in January but 08:00 in July', () => {
    const jan = { start: Date.parse('2027-01-13T12:00:00Z'), end: Date.parse('2027-01-13T12:30:00Z') };
    const jul = { start: Date.parse('2026-07-15T12:00:00Z'), end: Date.parse('2026-07-15T12:30:00Z') };
    expect(openingHoursOverlap(jan, ['DUR'])).toEqual([]);
    expect(openingHoursOverlap(jul, ['DUR'])[0]?.minutes).toBe(30);
  });

  it('counts only the minutes inside opening hours', () => {
    const [hit] = openingHoursOverlap(win('2027-01-13 17:00', 120), ['DUR']);
    expect(hit?.minutes).toBe(60);
  });

  it('knows which clinics open on Saturday mornings', () => {
    const sat = win('2027-01-23 09:00', 60);
    expect(openingHoursOverlap(sat, ['AVL', 'DUR', 'KNX', 'CLT']).map((h) => h.site)).toEqual([
      'AVL',
      'KNX',
      'CLT',
    ]);
  });

  it('treats clinics as closed on holidays', () => {
    expect(openingHoursOverlap(win('2027-01-18 10:00', 60), ['AVL'])).toEqual([]);
  });

  it('includes the early hours of a window that started the evening before', () => {
    const overnight = win('2027-01-12 22:00', 11 * 60);
    expect(openingHoursOverlap(overnight, ['DUR'])[0]?.minutes).toBe(90);
  });

  it('warns about user-facing systems in opening hours, and says who is open', () => {
    const c = mk({ systems: ['ehr', 'backup'], sites: ['AVL', 'DUR'], window: win('2027-02-03 17:00', 120) });
    const [hit] = detectConflicts(c, [], []);
    expect(hit).toMatchObject({ kind: 'clinic_hours', severity: 'warning', systems: ['ehr'] });
    expect(hit?.detail).toContain('Staff at Asheville and Durham use ChartWell EHR');
    expect(hit?.detail).toContain('open for 1h of the window');
  });

  it('does not warn about back-office systems', () => {
    const c = mk({ systems: ['backup'], sites: ['AVL'], window: win('2027-02-03 10:00', 60) });
    expect(detectConflicts(c, [], [])).toEqual([]);
    expect(userImpactOf(c)).toBe('none');
    expect(userImpactOf({ ...c, systems: ['ehr'] })).toBe('clinic_hours');
    expect(userImpactOf({ ...c, systems: ['ehr'], window: win('2027-02-03 19:00', 60) })).toBe('after_hours');
  });

  it('applies the remote team hours to the remote site', () => {
    expect(openingHoursOverlap(win('2027-02-03 17:30', 60), ['REM'])).toEqual([]);
    expect(openingHoursOverlap(win('2027-02-03 16:30', 60), ['REM'])[0]?.minutes).toBe(30);
  });
});

describe('ordering', () => {
  it('lists blockers before warnings', () => {
    const c = mk({ systems: ['wifi'], sites: ['AVL'], window: win('2027-01-09 09:00', 120) });
    const other = mk({ systems: ['fw'], window: win('2027-01-09 10:00', 60) });
    const kinds = detectConflicts(c, [other], blackouts).map((x) => `${x.severity}:${x.kind}`);
    expect(kinds).toEqual(['blocker:blackout', 'warning:dependency', 'warning:clinic_hours']);
  });
});

describe('describing spans', () => {
  it('says all day for whole Eastern days, and gives times otherwise', () => {
    expect(describeSpan({ start: et('2027-01-01 00:00'), end: et('2027-01-02 00:00') })).toBe(
      'Fri 1 Jan, all day',
    );
    expect(describeSpan({ start: et('2026-12-30 00:00'), end: et('2027-01-05 00:00') })).toBe(
      'Wed 30 Dec to Mon 4 Jan, all day',
    );
    expect(describeSpan({ start: et('2027-01-09 07:00'), end: et('2027-01-09 14:00') })).toBe(
      'Sat 9 Jan, 07:00 to 14:00 EST',
    );
    expect(describeSpan({ start: et('2027-03-13 22:00'), end: et('2027-03-14 04:00') })).toBe(
      'Sat 13 Mar, 22:00 to Sun 14 Mar, 04:00 EDT',
    );
  });

  it('names payroll blackouts by their payday', () => {
    const b = blackoutsBetween('2027-01-13', '2027-01-16').find((x) => x.kind === 'payroll_run');
    expect(b?.name).toBe('Payroll run for payday 15 Jan 2027');
  });
});
