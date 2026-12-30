/** Company holidays, business days and the blackout periods that changes must avoid. */
import { upstreamOf, type SystemId, SYSTEM_IDS, systemById, dependencyPath, describePath } from './org';
import {
  addDays,
  daysInMonth,
  formatDateKey,
  HQ_TZ,
  makeDateKey,
  parseDateKey,
  startOfLocalDay,
  weekdayOf,
  zonedToUtc,
  type DateKey,
  type Interval,
} from './time';

export interface Holiday {
  date: DateKey;
  name: string;
}

/** The nth weekday of a month (n = -1 for the last). */
function nthWeekday(year: number, month: number, weekday: number, n: number): DateKey {
  if (n > 0) {
    const first = makeDateKey(year, month, 1);
    const shift = (weekday - weekdayOf(first) + 7) % 7;
    return addDays(first, shift + (n - 1) * 7);
  }
  const last = makeDateKey(year, month, daysInMonth(year, month));
  const shift = (weekdayOf(last) - weekday + 7) % 7;
  return addDays(last, -shift);
}

/** A fixed-date holiday that falls on a weekend is observed on the Friday before or the Monday after. */
function observed(date: DateKey): DateKey {
  const wd = weekdayOf(date);
  if (wd === 6) return addDays(date, -1);
  if (wd === 0) return addDays(date, 1);
  return date;
}

function holidaysForYear(year: number): Holiday[] {
  const thanksgiving = nthWeekday(year, 11, 4, 4);
  return [
    { date: observed(makeDateKey(year, 1, 1)), name: "New Year's Day" },
    { date: nthWeekday(year, 1, 1, 3), name: 'Martin Luther King Jr. Day' },
    { date: nthWeekday(year, 5, 1, -1), name: 'Memorial Day' },
    { date: observed(makeDateKey(year, 6, 19)), name: 'Juneteenth' },
    { date: observed(makeDateKey(year, 7, 4)), name: 'Independence Day' },
    { date: nthWeekday(year, 9, 1, 1), name: 'Labor Day' },
    { date: thanksgiving, name: 'Thanksgiving' },
    { date: addDays(thanksgiving, 1), name: 'Day after Thanksgiving' },
    { date: observed(makeDateKey(year, 12, 25)), name: 'Christmas Day' },
  ];
}

/**
 * Cedarline's observed holidays whose observed date falls in the year. New Year's Day 2028 is a
 * Saturday, so it is observed on Friday 31 December 2027 and belongs to 2027's list.
 */
export function holidaysIn(year: number): Holiday[] {
  return [...holidaysForYear(year), ...holidaysForYear(year + 1)]
    .filter((h) => parseDateKey(h.date).year === year)
    .sort((a, b) => a.date.localeCompare(b.date));
}

const holidayCache = new Map<number, Map<DateKey, string>>();
export function holidayOn(date: DateKey): string | undefined {
  const { year } = parseDateKey(date);
  let map = holidayCache.get(year);
  if (!map) {
    map = new Map(holidaysIn(year).map((h) => [h.date, h.name]));
    holidayCache.set(year, map);
  }
  return map.get(date);
}

export function isBusinessDay(date: DateKey): boolean {
  const wd = weekdayOf(date);
  return wd !== 0 && wd !== 6 && holidayOn(date) === undefined;
}

/** Move forward (or back, for negative n) by n business days. Zero returns the date unchanged. */
export function addBusinessDays(date: DateKey, n: number): DateKey {
  let d = date;
  let left = Math.abs(n);
  const step = n < 0 ? -1 : 1;
  while (left > 0) {
    d = addDays(d, step);
    if (isBusinessDay(d)) left--;
  }
  return d;
}

/** Business days after `from` up to and including `to`. Negative if `to` is earlier. */
export function businessDaysBetween(from: DateKey, to: DateKey): number {
  if (to < from) return -businessDaysBetween(to, from);
  let count = 0;
  for (let d = from; d < to;) {
    d = addDays(d, 1);
    if (isBusinessDay(d)) count++;
  }
  return count;
}

export function lastBusinessDaysOfMonth(year: number, month: number, count: number): DateKey[] {
  const out: DateKey[] = [];
  let d = makeDateKey(year, month, daysInMonth(year, month));
  while (out.length < count) {
    if (isBusinessDay(d)) out.unshift(d);
    d = addDays(d, -1);
  }
  return out;
}

export function firstBusinessDayOfMonth(year: number, month: number): DateKey {
  const d = makeDateKey(year, month, 1);
  return isBusinessDay(d) ? d : addBusinessDays(d, 1);
}

/** Paydays are the 15th and the last day of the month, moved back to a business day. */
export function paydaysOf(year: number, month: number): DateKey[] {
  const back = (d: DateKey) => (isBusinessDay(d) ? d : addBusinessDays(d, -1));
  return [back(makeDateKey(year, month, 15)), back(makeDateKey(year, month, daysInMonth(year, month)))];
}

export type BlackoutKind = 'billing_close' | 'flu_saturday' | 'holiday' | 'payroll_run';

export interface Blackout extends Interval {
  id: string;
  kind: BlackoutKind;
  name: string;
  /** Systems frozen during the blackout. Anything they depend on is frozen with them. */
  systems: SystemId[];
  reason: string;
}

export const BLACKOUT_RULES: {
  kind: BlackoutKind;
  name: string;
  when: string;
  systems: SystemId[];
  reason: string;
}[] = [
  {
    kind: 'billing_close',
    name: 'Month-end billing close',
    when: 'From 00:00 on the second-last business day of the month to the end of the first business day of the next month',
    systems: ['billing', 'iface', 'ehr'],
    reason:
      'Revenue cycle posts charges, works rejections and closes the month. A failed claim batch now delays cash for weeks.',
  },
  {
    kind: 'payroll_run',
    name: 'Payroll run',
    when: 'The business day before each payday and payday itself (paydays are the 15th and the last day, moved back to a business day)',
    systems: ['payroll'],
    reason: 'Payroll is calculated and sent to the bank. A broken payroll system means staff are paid late.',
  },
  {
    kind: 'flu_saturday',
    name: 'Flu clinic Saturday',
    when: 'Every Saturday from October to January, 07:00 to 14:00',
    systems: ['ehr', 'wifi', 'voip', 'print'],
    reason: 'Walk-in flu and COVID vaccination clinics run at every site with a skeleton IT team.',
  },
  {
    kind: 'holiday',
    name: 'Company holiday',
    when: 'All day on each observed company holiday',
    systems: [...SYSTEM_IDS],
    reason: 'IT is on call only and vendors are on holiday support. Nobody is around to back a change out.',
  },
];

const rule = (kind: BlackoutKind) => {
  const r = BLACKOUT_RULES.find((x) => x.kind === kind);
  if (!r) throw new Error(kind);
  return r;
};

const local = (date: DateKey, hour: number, tz: string) =>
  zonedToUtc({ ...parseDateKey(date), hour, minute: 0 }, tz);

/** Every blackout that touches the local dates from `from` to `to` inclusive. */
export function blackoutsBetween(from: DateKey, to: DateKey, tz: string = HQ_TZ): Blackout[] {
  const out: Blackout[] = [];
  const { year: y0, month: m0 } = parseDateKey(addDays(from, -40));
  const { year: y1, month: m1 } = parseDateKey(addDays(to, 40));
  const months: { y: number; m: number }[] = [];
  for (let y = y0, m = m0; y < y1 || (y === y1 && m <= m1);) {
    months.push({ y, m });
    if (m === 12) {
      y++;
      m = 1;
    } else m++;
  }
  for (const { y, m } of months) {
    // Month-end billing close.
    const [closeStart] = lastBusinessDaysOfMonth(y, m, 2);
    const next = m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 };
    const firstNext = firstBusinessDayOfMonth(next.y, next.m);
    const bc = rule('billing_close');
    if (closeStart)
      out.push({
        id: `BC-${makeDateKey(y, m, 1).slice(0, 7)}`,
        kind: 'billing_close',
        name: `${bc.name} (${new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })})`,
        start: startOfLocalDay(closeStart, tz),
        end: startOfLocalDay(addDays(firstNext, 1), tz),
        systems: bc.systems,
        reason: bc.reason,
      });
    // Payroll runs.
    const pr = rule('payroll_run');
    for (const payday of paydaysOf(y, m)) {
      out.push({
        id: `PR-${payday}`,
        kind: 'payroll_run',
        name: `${pr.name} for payday ${formatDateKey(payday, false)}`,
        start: startOfLocalDay(addBusinessDays(payday, -1), tz),
        end: startOfLocalDay(addDays(payday, 1), tz),
        systems: pr.systems,
        reason: pr.reason,
      });
    }
    // Flu clinic Saturdays, October to January.
    if (m >= 10 || m === 1) {
      const fs = rule('flu_saturday');
      for (let d = nthWeekday(y, m, 6, 1); parseDateKey(d).month === m; d = addDays(d, 7)) {
        out.push({
          id: `FS-${d}`,
          kind: 'flu_saturday',
          name: fs.name,
          start: local(d, 7, tz),
          end: local(d, 14, tz),
          systems: fs.systems,
          reason: fs.reason,
        });
      }
    }
  }
  for (let y = y0; y <= y1; y++) {
    const hr = rule('holiday');
    for (const h of holidaysIn(y)) {
      out.push({
        id: `HO-${h.date}`,
        kind: 'holiday',
        name: h.name,
        start: startOfLocalDay(h.date, tz),
        end: startOfLocalDay(addDays(h.date, 1), tz),
        systems: hr.systems,
        reason: hr.reason,
      });
    }
  }
  const lo = startOfLocalDay(from, tz);
  const hi = startOfLocalDay(addDays(to, 1), tz);
  const seen = new Set<string>();
  return out
    .filter((b) => b.start < hi && lo < b.end)
    .filter((b) => (seen.has(b.id) ? false : (seen.add(b.id), true)))
    .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
}

/**
 * Why a blackout covers a system, or undefined if it does not. A blackout freezes its own systems and
 * everything they depend on, because a firewall change can break the billing link just as surely as a
 * billing change can.
 */
export function blackoutCovers(b: Pick<Blackout, 'systems'>, system: SystemId): string | undefined {
  if (b.systems.includes(system)) return `${systemById(system).name} is frozen`;
  for (const frozen of b.systems) {
    if (upstreamOf(frozen).includes(system)) {
      const path = dependencyPath(frozen, system);
      if (path) return `${systemById(system).name} is frozen too, because ${describePath(path)}`;
    }
  }
  return undefined;
}
