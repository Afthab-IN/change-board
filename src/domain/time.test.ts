import { describe, expect, it } from 'vitest';
import {
  addDays,
  dateKeyOf,
  daysBetween,
  formatDuration,
  formatWindow,
  fromLocalInput,
  intersection,
  monthKeyOf,
  offsetMinutes,
  overlaps,
  startOfLocalDay,
  toLocalInput,
  weekdayOf,
  zonedParts,
  zonedToUtc,
  zoneAbbrev,
} from './time';

const iso = (ms: number) => new Date(ms).toISOString();

describe('zone offsets', () => {
  it('New York is five hours behind UTC in winter and four in summer', () => {
    expect(offsetMinutes(Date.parse('2026-01-15T12:00:00Z'))).toBe(-300);
    expect(offsetMinutes(Date.parse('2026-07-15T12:00:00Z'))).toBe(-240);
  });

  it('switches at 07:00 UTC on the second Sunday of March 2027 and 06:00 UTC on 1 November 2026', () => {
    expect(offsetMinutes(Date.parse('2027-03-14T06:59:00Z'))).toBe(-300);
    expect(offsetMinutes(Date.parse('2027-03-14T07:00:00Z'))).toBe(-240);
    expect(offsetMinutes(Date.parse('2026-11-01T05:59:00Z'))).toBe(-240);
    expect(offsetMinutes(Date.parse('2026-11-01T06:00:00Z'))).toBe(-300);
  });

  it('works for other zones too', () => {
    expect(offsetMinutes(Date.parse('2026-07-15T12:00:00Z'), 'America/Chicago')).toBe(-300);
    expect(offsetMinutes(Date.parse('2026-07-15T12:00:00Z'), 'UTC')).toBe(0);
  });

  it('names the zone EST or EDT', () => {
    expect(zoneAbbrev(Date.parse('2026-12-31T12:00:00Z'))).toBe('EST');
    expect(zoneAbbrev(Date.parse('2026-06-30T12:00:00Z'))).toBe('EDT');
  });
});

describe('wall time to instant', () => {
  it('converts ordinary winter and summer times', () => {
    expect(iso(zonedToUtc({ year: 2026, month: 12, day: 31, hour: 20, minute: 0 }))).toBe(
      '2027-01-01T01:00:00.000Z',
    );
    expect(iso(zonedToUtc({ year: 2026, month: 6, day: 13, hour: 21, minute: 0 }))).toBe(
      '2026-06-14T01:00:00.000Z',
    );
  });

  it('resolves the repeated hour when clocks go back to the first occurrence (EDT)', () => {
    expect(iso(zonedToUtc({ year: 2026, month: 11, day: 1, hour: 1, minute: 30 }))).toBe(
      '2026-11-01T05:30:00.000Z',
    );
  });

  it('moves a time skipped when clocks go forward on by the gap', () => {
    const t = zonedToUtc({ year: 2027, month: 3, day: 14, hour: 2, minute: 30 });
    expect(iso(t)).toBe('2027-03-14T07:30:00.000Z');
    expect(zonedParts(t).hour).toBe(3);
  });

  it('round-trips through zonedParts for every hour of a DST day', () => {
    for (let h = 0; h < 24; h++) {
      if (h === 2) continue;
      const t = zonedToUtc({ year: 2027, month: 3, day: 14, hour: h, minute: 15 });
      const p = zonedParts(t);
      expect([p.day, p.hour, p.minute]).toEqual([14, h, 15]);
    }
  });

  it('local midnight is 05:00 UTC in winter and 04:00 UTC in summer', () => {
    expect(iso(startOfLocalDay('2026-12-30'))).toBe('2026-12-30T05:00:00.000Z');
    expect(iso(startOfLocalDay('2026-07-01'))).toBe('2026-07-01T04:00:00.000Z');
  });
});

describe('local dates', () => {
  it('an instant after midnight UTC can still be the previous day in New York', () => {
    expect(dateKeyOf(Date.parse('2026-12-25T01:00:00Z'))).toBe('2026-12-24');
    expect(monthKeyOf(Date.parse('2026-07-01T02:00:00Z'))).toBe('2026-06');
  });

  it('adds days across months, years and leap days', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(daysBetween('2026-12-30', '2027-01-04')).toBe(5);
  });

  it('knows the weekday', () => {
    expect(weekdayOf('2026-12-30')).toBe(3);
    expect(weekdayOf('2027-01-16')).toBe(6);
  });
});

describe('intervals', () => {
  const a = { start: 0, end: 10 };
  it('treats touching windows as not overlapping', () => {
    expect(overlaps(a, { start: 10, end: 20 })).toBe(false);
    expect(overlaps(a, { start: 9, end: 20 })).toBe(true);
    expect(intersection(a, { start: 10, end: 20 })).toBeUndefined();
    expect(intersection(a, { start: 4, end: 20 })).toEqual({ start: 4, end: 10 });
  });

  it('contains a window that sits inside another', () => {
    expect(overlaps(a, { start: 2, end: 3 })).toBe(true);
  });
});

describe('formatting and form inputs', () => {
  it('formats windows in Eastern time, across midnight when needed', () => {
    const start = zonedToUtc({ year: 2027, month: 1, day: 16, hour: 21, minute: 0 });
    expect(formatWindow({ start, end: start + 2 * 3600_000 })).toBe('Sat 16 Jan 2027, 21:00 to 23:00 EST');
    expect(formatWindow({ start, end: start + 6 * 3600_000 })).toBe(
      'Sat 16 Jan 2027, 21:00 to Sun 17 Jan, 03:00 EST',
    );
  });

  it('reads a datetime-local value as Eastern time whatever the browser zone is', () => {
    const t = fromLocalInput('2026-07-18T22:00');
    expect(t && iso(t)).toBe('2026-07-19T02:00:00.000Z');
    expect(toLocalInput(t as number)).toBe('2026-07-18T22:00');
    expect(fromLocalInput('not a date')).toBeUndefined();
  });

  it('formats durations', () => {
    expect(formatDuration(45 * 60_000)).toBe('45m');
    expect(formatDuration(150 * 60_000)).toBe('2h 30m');
    expect(formatDuration(3 * 3600_000)).toBe('3h');
    expect(formatDuration(28 * 3600_000)).toBe('1d 4h');
  });
});
