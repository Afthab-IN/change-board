import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from './csv';
import {
  dependencyPath,
  describePath,
  downstreamOf,
  PEOPLE,
  SITES,
  SYSTEMS,
  SYSTEM_IDS,
  upstreamOf,
} from './org';

describe('dependency map', () => {
  it('only refers to known systems and has no cycles', () => {
    for (const s of SYSTEMS) {
      for (const d of s.dependsOn) expect(SYSTEM_IDS).toContain(d);
      expect(dependencyPath(s.id, s.id)).toBeUndefined();
      for (const up of upstreamOf(s.id)) expect(upstreamOf(up)).not.toContain(s.id);
    }
  });

  it('finds the shortest chain', () => {
    expect(dependencyPath('billing', 'ehr')).toEqual(['billing', 'iface', 'ehr']);
    expect(dependencyPath('billing', 'fw')).toEqual(['billing', 'fw']);
    expect(dependencyPath('print', 'dns')).toEqual(['print', 'mdm', 'm365', 'dns']);
    expect(dependencyPath('fw', 'billing')).toBeUndefined();
  });

  it('describes a chain in words', () => {
    expect(describePath(['billing', 'iface', 'ehr'])).toBe(
      'Billing clearinghouse link depends on EHR interface engine, which depends on ChartWell EHR',
    );
    expect(describePath(['fw'])).toBe('Firewalls and SD-WAN');
  });

  it('knows what sits upstream and downstream', () => {
    expect(upstreamOf('billing').sort()).toEqual(['dns', 'ehr', 'fw', 'iface']);
    expect(downstreamOf('fw').sort()).toEqual(['backup', 'billing', 'ehr', 'iface', 'print', 'voip', 'wifi']);
    expect(downstreamOf('payroll')).toEqual([]);
  });

  it('gives every system an owner who exists', () => {
    const ids = PEOPLE.map((p) => p.id);
    for (const s of SYSTEMS) expect(ids).toContain(s.owner);
  });

  it('has nine clinics and the remote team, all in Eastern time', () => {
    expect(SITES.filter((s) => s.kind === 'clinic')).toHaveLength(9);
    expect(new Set(SITES.map((s) => s.tz))).toEqual(new Set(['America/New_York']));
  });
});

describe('CSV', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(12)).toBe('12');
  });

  it('defuses spreadsheet formulas', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('-cmd')).toBe("'-cmd");
    expect(csvCell('@SUM')).toBe("'@SUM");
    expect(csvCell(-5)).toBe('-5');
  });

  it('builds rows with CRLF line endings', () => {
    expect(toCsv(['a', 'b'], [[1, 'x']])).toBe('a,b\r\n1,x\r\n');
  });
});
