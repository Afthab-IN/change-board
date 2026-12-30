import { describe, expect, it } from 'vitest';
import {
  addBusinessDays,
  blackoutCovers,
  blackoutsBetween,
  businessDaysBetween,
  firstBusinessDayOfMonth,
  holidaysIn,
  isBusinessDay,
  lastBusinessDaysOfMonth,
  paydaysOf,
} from './calendar';
import { SYSTEM_IDS } from './org';
import { et } from './testkit';

describe('company holidays', () => {
  it('lists the 2026 observed dates', () => {
    expect(holidaysIn(2026).map((h) => h.date)).toEqual([
      '2026-01-01',
      '2026-01-19',
      '2026-05-25',
      '2026-06-19',
      '2026-07-03', // 4 July 2026 is a Saturday
      '2026-09-07',
      '2026-11-26',
      '2026-11-27',
      '2026-12-25',
    ]);
  });

  it('moves a Sunday holiday to the Monday', () => {
    // 4 July 2027 is a Sunday.
    expect(holidaysIn(2027).find((h) => h.name === 'Independence Day')?.date).toBe('2027-07-05');
  });

  it("puts New Year's Day 2028, a Saturday, on Friday 31 December 2027", () => {
    expect(holidaysIn(2027).at(-1)).toEqual({ date: '2027-12-31', name: "New Year's Day" });
    expect(holidaysIn(2028).some((h) => h.name === "New Year's Day")).toBe(false);
  });

  it('finds MLK Day and Thanksgiving by weekday rules', () => {
    expect(holidaysIn(2027).find((h) => h.name.startsWith('Martin'))?.date).toBe('2027-01-18');
    expect(holidaysIn(2027).find((h) => h.name === 'Thanksgiving')?.date).toBe('2027-11-25');
    expect(holidaysIn(2027).find((h) => h.name === 'Memorial Day')?.date).toBe('2027-05-31');
  });
});

describe('business days', () => {
  it('skips weekends and holidays', () => {
    expect(isBusinessDay('2026-12-30')).toBe(true);
    expect(isBusinessDay('2026-12-25')).toBe(false);
    expect(isBusinessDay('2027-01-01')).toBe(false);
    expect(isBusinessDay('2027-01-02')).toBe(false);
  });

  it('counts forward over Christmas and New Year', () => {
    expect(addBusinessDays('2026-12-24', 5)).toBe('2027-01-04');
    expect(addBusinessDays('2026-12-31', 1)).toBe('2027-01-04');
    expect(addBusinessDays('2027-01-04', -1)).toBe('2026-12-31');
    expect(addBusinessDays('2026-12-30', 0)).toBe('2026-12-30');
  });

  it('counts the business days between two dates, in either direction', () => {
    expect(businessDaysBetween('2026-12-28', '2026-12-31')).toBe(3);
    expect(businessDaysBetween('2026-12-31', '2027-01-04')).toBe(1);
    expect(businessDaysBetween('2027-01-04', '2026-12-31')).toBe(-1);
    expect(businessDaysBetween('2027-01-15', '2027-01-15')).toBe(0);
    expect(businessDaysBetween('2027-01-15', '2027-01-19')).toBe(1); // weekend and MLK Day
  });

  it('finds month ends, month starts and paydays', () => {
    expect(lastBusinessDaysOfMonth(2026, 12, 2)).toEqual(['2026-12-30', '2026-12-31']);
    expect(lastBusinessDaysOfMonth(2027, 1, 2)).toEqual(['2027-01-28', '2027-01-29']);
    expect(firstBusinessDayOfMonth(2027, 1)).toBe('2027-01-04');
    expect(paydaysOf(2027, 1)).toEqual(['2027-01-15', '2027-01-29']);
    expect(paydaysOf(2026, 11)).toEqual(['2026-11-13', '2026-11-30']);
  });
});

describe('blackouts', () => {
  const list = blackoutsBetween('2026-12-01', '2027-01-31');
  const byId = (id: string) => list.find((b) => b.id === id);

  it('freezes billing from the second-last business day to the end of the first business day, holiday and weekend included', () => {
    const dec = byId('BC-2026-12');
    expect(dec?.start).toBe(et('2026-12-30 00:00'));
    expect(dec?.end).toBe(et('2027-01-05 00:00'));
    expect(dec?.systems).toEqual(['billing', 'iface', 'ehr']);
  });

  it('runs flu Saturdays 07:00 to 14:00 Eastern from October to January only', () => {
    const jan9 = byId('FS-2027-01-09');
    expect(jan9?.start).toBe(et('2027-01-09 07:00'));
    expect(jan9?.end).toBe(et('2027-01-09 14:00'));
    const spring = blackoutsBetween('2027-02-01', '2027-09-30').filter((b) => b.kind === 'flu_saturday');
    expect(spring).toEqual([]);
    const oct = blackoutsBetween('2026-10-01', '2026-10-31').filter((b) => b.kind === 'flu_saturday');
    expect(oct.map((b) => b.id)).toEqual([
      'FS-2026-10-03',
      'FS-2026-10-10',
      'FS-2026-10-17',
      'FS-2026-10-24',
      'FS-2026-10-31',
    ]);
    // 07:00 in October is daylight time: 11:00 UTC, not 12:00.
    expect(new Date(oct[0]!.start).toISOString()).toBe('2026-10-03T11:00:00.000Z');
  });

  it('freezes payroll the business day before payday and on payday', () => {
    const run = byId('PR-2027-01-15');
    expect(run?.start).toBe(et('2027-01-14 00:00'));
    expect(run?.end).toBe(et('2027-01-16 00:00'));
    expect(run?.systems).toEqual(['payroll']);
  });

  it('freezes everything on holidays', () => {
    const mlk = byId('HO-2027-01-18');
    expect(mlk?.name).toBe('Martin Luther King Jr. Day');
    expect(mlk?.systems).toEqual(SYSTEM_IDS);
  });

  it('only returns blackouts touching the range, once each, in order', () => {
    const ids = list.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(list.every((b, i) => i === 0 || list[i - 1]!.start <= b.start)).toBe(true);
    expect(blackoutsBetween('2027-01-06', '2027-01-06')).toEqual([]);
  });

  it('covers a frozen system, and anything it depends on, with the reason', () => {
    const billing = { systems: ['billing' as const] };
    expect(blackoutCovers(billing, 'billing')).toBe('Billing clearinghouse link is frozen');
    expect(blackoutCovers(billing, 'ehr')).toMatch(
      /ChartWell EHR is frozen too, because Billing clearinghouse link depends on EHR interface engine, which depends on ChartWell EHR/,
    );
    expect(blackoutCovers(billing, 'fw')).toMatch(
      /Billing clearinghouse link depends on Firewalls and SD-WAN/,
    );
    expect(blackoutCovers(billing, 'voip')).toBeUndefined();
    expect(blackoutCovers({ systems: ['payroll'] }, 'dns')).toMatch(
      /Payroll and HR system depends on Microsoft 365/,
    );
  });
});
