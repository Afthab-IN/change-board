/**
 * Time zone arithmetic without a library. Every change window is stored as UTC epoch milliseconds,
 * and every rule that talks about a wall clock (clinic hours, blackouts, business days) is evaluated
 * in the site's own IANA time zone through Intl, so daylight saving changes are handled correctly.
 */

export const HQ_TZ = 'America/New_York';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** A calendar date with no time zone, as `YYYY-MM-DD`. */
export type DateKey = string;

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 is Sunday, 6 is Saturday. */
  weekday: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      weekday: 'short',
    });
    formatters.set(tz, f);
  }
  return f;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Wall-clock parts of an instant in a time zone. */
export function zonedParts(ms: number, tz: string = HQ_TZ): ZonedParts {
  const out: ZonedParts = { year: 0, month: 0, day: 0, hour: 0, minute: 0, second: 0, weekday: 0 };
  for (const p of formatter(tz).formatToParts(new Date(ms))) {
    if (p.type === 'weekday') out.weekday = WEEKDAYS.indexOf(p.value);
    else if (p.type in out) out[p.type as Exclude<keyof ZonedParts, 'weekday'>] = Number(p.value);
  }
  if (out.hour === 24) out.hour = 0;
  return out;
}

/** Minutes the zone is ahead of UTC at this instant (New York is -300 in winter, -240 in summer). */
export function offsetMinutes(ms: number, tz: string = HQ_TZ): number {
  const p = zonedParts(ms, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / MINUTE);
}

export interface WallTime {
  year: number;
  month: number;
  day: number;
  hour?: number;
  minute?: number;
}

/**
 * The instant at which a wall-clock time occurs in a zone. Times that occur twice when clocks go back
 * resolve to the first occurrence; times skipped when clocks go forward move forward by the gap
 * (02:30 on a spring-forward night becomes 03:30), the same as Temporal's "compatible" choice.
 */
export function zonedToUtc(t: WallTime, tz: string = HQ_TZ): number {
  const guess = Date.UTC(t.year, t.month - 1, t.day, t.hour ?? 0, t.minute ?? 0);
  // Offsets a day either side cover both sides of any transition (zones never change twice in two days).
  const before = offsetMinutes(guess - DAY, tz);
  const after = offsetMinutes(guess + DAY, tz);
  const valid = [...new Set([before, after])]
    .map((o) => guess - o * MINUTE)
    .filter((instant) => offsetMinutes(instant, tz) * MINUTE === guess - instant)
    .sort((a, b) => a - b);
  // In a spring-forward gap no reading is valid; using the offset from before the gap moves forward.
  return valid[0] ?? guess - before * MINUTE;
}

/** The local calendar date of an instant. */
export function dateKeyOf(ms: number, tz: string = HQ_TZ): DateKey {
  const p = zonedParts(ms, tz);
  return makeDateKey(p.year, p.month, p.day);
}

export function makeDateKey(year: number, month: number, day: number): DateKey {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function parseDateKey(key: DateKey): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) throw new Error(`Not a date: ${key}`);
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

/** Plain calendar arithmetic on dates (no time zone involved). */
export function addDays(key: DateKey, days: number): DateKey {
  const { year, month, day } = parseDateKey(key);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return makeDateKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** 0 is Sunday. */
export function weekdayOf(key: DateKey): number {
  const { year, month, day } = parseDateKey(key);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Whole days from a to b (b minus a). */
export function daysBetween(a: DateKey, b: DateKey): number {
  const pa = parseDateKey(a);
  const pb = parseDateKey(b);
  return Math.round(
    (Date.UTC(pb.year, pb.month - 1, pb.day) - Date.UTC(pa.year, pa.month - 1, pa.day)) / DAY,
  );
}

/** Midnight at the start of a local date, as an instant. */
export function startOfLocalDay(key: DateKey, tz: string = HQ_TZ): number {
  return zonedToUtc({ ...parseDateKey(key), hour: 0, minute: 0 }, tz);
}

/** `YYYY-MM` of the local date of an instant. */
export function monthKeyOf(ms: number, tz: string = HQ_TZ): string {
  return dateKeyOf(ms, tz).slice(0, 7);
}

export interface Interval {
  start: number;
  end: number;
}

/** Half-open intervals overlap when each starts before the other ends; touching windows do not. */
export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

export function intersection(a: Interval, b: Interval): Interval | undefined {
  const start = Math.max(a.start, b.start);
  const end = Math.min(a.end, b.end);
  return start < end ? { start, end } : undefined;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const monthName = (month: number, long = false) => (long ? MONTHS_LONG : MONTHS)[month - 1] ?? '';
export const weekdayName = (weekday: number) => WEEKDAYS[weekday] ?? '';

const pad = (n: number) => String(n).padStart(2, '0');

/** `21:00` */
export function formatClock(ms: number, tz: string = HQ_TZ): string {
  const p = zonedParts(ms, tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** `Thu 31 Dec` */
export function formatDay(ms: number, tz: string = HQ_TZ): string {
  const p = zonedParts(ms, tz);
  return `${weekdayName(p.weekday)} ${p.day} ${monthName(p.month)}`;
}

/** `Thu 31 Dec 2026, 21:00` */
export function formatDateTime(ms: number, tz: string = HQ_TZ, withYear = true): string {
  const p = zonedParts(ms, tz);
  return `${weekdayName(p.weekday)} ${p.day} ${monthName(p.month)}${withYear ? ` ${p.year}` : ''}, ${pad(p.hour)}:${pad(p.minute)}`;
}

/** `Thu 31 Dec 2026` from a date key. */
export function formatDateKey(key: DateKey, withWeekday = true): string {
  const { year, month, day } = parseDateKey(key);
  return `${withWeekday ? `${weekdayName(weekdayOf(key))} ` : ''}${day} ${monthName(month)} ${year}`;
}

/** Zone abbreviation at an instant, EST or EDT for New York. */
export function zoneAbbrev(ms: number, tz: string = HQ_TZ): string {
  const part = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' })
    .formatToParts(new Date(ms))
    .find((p) => p.type === 'timeZoneName');
  return part?.value ?? '';
}

/** `Thu 31 Dec, 21:00 to 23:00 EST` or across days `Sat 16 Jan, 21:00 to Sun 17 Jan, 03:00 EST`. */
export function formatWindow(w: Interval, tz: string = HQ_TZ): string {
  const sameDay = dateKeyOf(w.start, tz) === dateKeyOf(w.end - 1, tz);
  const end = sameDay ? formatClock(w.end, tz) : `${formatDay(w.end, tz)}, ${formatClock(w.end, tz)}`;
  return `${formatDay(w.start, tz)} ${zonedParts(w.start, tz).year}, ${formatClock(w.start, tz)} to ${end} ${zoneAbbrev(w.start, tz)}`;
}

/** `2h 30m`, `45m`, `3d 4h` */
export function formatDuration(ms: number): string {
  const totalMinutes = Math.round(Math.abs(ms) / MINUTE);
  const d = Math.floor(totalMinutes / 1440);
  const h = Math.floor((totalMinutes % 1440) / 60);
  const m = totalMinutes % 60;
  if (d > 0) return h > 0 ? `${d}d ${h}h` : `${d}d`;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

/** Value for an `<input type="datetime-local">`, read in the given zone (not the browser's). */
export function toLocalInput(ms: number, tz: string = HQ_TZ): string {
  const p = zonedParts(ms, tz);
  return `${makeDateKey(p.year, p.month, p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Parse an `<input type="datetime-local">` value as wall time in the given zone. */
export function fromLocalInput(value: string, tz: string = HQ_TZ): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return undefined;
  return zonedToUtc({ year: +m[1]!, month: +m[2]!, day: +m[3]!, hour: +m[4]!, minute: +m[5]! }, tz);
}
