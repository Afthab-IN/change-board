import { describe, expect, it } from 'vitest';
import { computeMetrics, leadDays, median, monthRange, percent, rates } from './metrics';
import { et, mk, win } from './testkit';
import type { Change, Implementation } from './types';

const done = (end: string, over: Partial<Change> = {}, impl: Partial<Implementation> = {}): Change => {
  const e = et(end);
  return mk({
    status: 'completed',
    window: { start: e - 3600_000, end: e },
    submittedAt: e - 3600_000 - 4 * 86400_000,
    implementation: {
      start: e - 3600_000,
      end: e,
      outcome: 'successful',
      rolledBack: false,
      notes: '',
      by: 'tlindqvist',
      ...impl,
    },
    ...over,
  });
};

describe('rates', () => {
  it('counts only implemented changes', () => {
    const r = rates([
      done('2026-10-05 20:00'),
      done('2026-10-06 20:00', {}, { outcome: 'issues' }),
      done('2026-10-07 20:00', {}, { outcome: 'failed', rolledBack: true }),
      done('2026-10-08 20:00', { type: 'emergency' }),
      mk({ status: 'cancelled' }),
      mk({ status: 'scheduled' }),
    ]);
    expect(r).toMatchObject({
      implemented: 4,
      successful: 2,
      issues: 1,
      failed: 1,
      rolledBack: 1,
      emergency: 1,
    });
    expect(r.successRate).toBe(0.5);
    expect(r.failedRate).toBe(0.25);
    expect(r.emergencyRate).toBe(0.25);
  });

  it('leaves emergencies out of lead time, which is submission to window start', () => {
    const a = done('2026-10-05 20:00');
    const e = done('2026-10-06 20:00', { type: 'emergency' });
    e.submittedAt = e.window.start - 600_000;
    expect(leadDays(a)).toBe(4);
    expect(rates([a, e]).meanLeadDays).toBe(4);
  });

  it('returns zero rates and no lead time when nothing was implemented', () => {
    const r = rates([]);
    expect([r.successRate, r.failedRate, r.emergencyRate, r.meanLeadDays]).toEqual([0, 0, 0, undefined]);
  });

  it('takes the median of odd and even lists', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeUndefined();
  });
});

describe('monthly metrics', () => {
  it('buckets by the Eastern month the work finished, not the UTC month', () => {
    const lateJune = done('2026-06-30 22:00');
    expect(new Date(lateJune.implementation!.end).toISOString()).toBe('2026-07-01T02:00:00.000Z');
    const m = computeMetrics([lateJune], { from: '2026-06', to: '2026-07', now: et('2026-12-30 09:30') });
    expect(m.months.map((x) => [x.month, x.implemented])).toEqual([
      ['2026-06', 1],
      ['2026-07', 0],
    ]);
  });

  it('lists every month in range, across a year end', () => {
    expect(monthRange('2026-11', '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
  });

  it('counts a change against each system it touches', () => {
    const m = computeMetrics(
      [
        done('2026-10-05 20:00', { systems: ['dns', 'm365'] }, { outcome: 'failed' }),
        done('2026-10-06 20:00', { systems: ['m365'] }),
      ],
      { from: '2026-10', to: '2026-10', now: et('2026-12-30 09:30') },
    );
    expect(m.systems.find((s) => s.system === 'm365')).toMatchObject({
      implemented: 2,
      failed: 1,
      failedRate: 0.5,
    });
    expect(m.systems.find((s) => s.system === 'dns')).toMatchObject({ implemented: 1, failed: 1 });
    expect(m.systems[0]?.system).toBe('m365');
  });

  it('tracks review compliance', () => {
    const now = et('2026-12-30 09:30');
    const emergency = (end: string, reviewAt?: string) =>
      done(end, {
        type: 'emergency',
        review: reviewAt ? { at: et(reviewAt), by: 'rokoye', findings: '', actions: '' } : undefined,
      });
    const m = computeMetrics(
      [
        emergency('2026-11-09 07:35', '2026-11-12 10:00'),
        emergency('2026-10-14 17:30', '2026-10-26 10:00'),
        emergency('2026-12-22 12:40'),
        emergency('2026-12-01 12:00'),
        done('2026-12-02 20:00'),
      ],
      { from: '2026-10', to: '2026-12', now },
    );
    expect(m.reviews).toEqual({ required: 4, onTime: 1, late: 1, open: 1, overdue: 1 });
  });

  it('counts cancelled and rejected changes by their planned month', () => {
    const m = computeMetrics(
      [
        mk({ status: 'cancelled', window: win('2026-11-19 19:00', 60) }),
        mk({ status: 'rejected', window: win('2027-01-19 19:00', 60) }),
      ],
      { from: '2026-11', to: '2026-12', now: 0 },
    );
    expect([m.cancelled, m.rejected]).toEqual([1, 0]);
  });

  it('formats percentages', () => {
    expect(percent(0.075)).toBe('7.5%');
    expect(percent(1, 0)).toBe('100%');
  });
});
