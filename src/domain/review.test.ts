import { describe, expect, it } from 'vitest';
import { reviewDeadline, reviewDueDate, reviewRequirement, reviewStatus } from './review';
import { et, mk } from './testkit';
import type { Implementation } from './types';

const impl = (end: number, over: Partial<Implementation> = {}): Implementation => ({
  start: end - 3600_000,
  end,
  outcome: 'successful',
  rolledBack: false,
  notes: '',
  by: 'tlindqvist',
  ...over,
});

describe('when a review is required', () => {
  it('always for emergencies, for failures and rollbacks, and for high-risk normal changes', () => {
    expect(reviewRequirement(mk({ type: 'emergency' }), 'low')).toEqual({
      required: true,
      reasons: ['Emergency change'],
    });
    expect(reviewRequirement(mk({ implementation: impl(0, { outcome: 'failed' }) }), 'low').reasons).toEqual([
      'The change failed',
    ]);
    expect(
      reviewRequirement(mk({ implementation: impl(0, { outcome: 'issues', rolledBack: true }) }), 'low')
        .reasons,
    ).toEqual(['The change was rolled back']);
    expect(reviewRequirement(mk(), 'high').reasons).toEqual(['High risk']);
    expect(reviewRequirement(mk({ type: 'standard' }), 'high').required).toBe(false);
    expect(reviewRequirement(mk({ implementation: impl(0) }), 'medium').required).toBe(false);
  });
});

describe('review due dates', () => {
  it('counts five business days on the Eastern calendar, skipping Christmas and New Year', () => {
    // 20:00 on Thursday 24 December in Asheville is 01:00 UTC on the 25th.
    const end = et('2026-12-24 20:00');
    expect(new Date(end).toISOString()).toBe('2026-12-25T01:00:00.000Z');
    expect(reviewDueDate(end)).toBe('2027-01-04');
  });

  it('runs to the end of the due date, Eastern', () => {
    expect(reviewDeadline(et('2026-12-22 12:40'))).toBe(et('2026-12-31 00:00'));
  });

  it('counts from Friday to the next Friday', () => {
    expect(reviewDueDate(et('2027-02-05 22:00'))).toBe('2027-02-12');
  });

  it('counts weekend work from the next business day', () => {
    expect(reviewDueDate(et('2027-01-16 23:00'))).toBe('2027-01-25'); // MLK Day on the 18th
  });
});

describe('review status', () => {
  const emergency = mk({ type: 'emergency', implementation: impl(et('2026-12-22 12:40')) });

  it('is open until the due date, due on it, and overdue after it', () => {
    expect(reviewStatus(emergency, 'low', et('2026-12-29 09:00'))).toBe('open');
    expect(reviewStatus(emergency, 'low', et('2026-12-30 09:30'))).toBe('due_today');
    expect(reviewStatus(emergency, 'low', et('2026-12-30 23:59'))).toBe('due_today');
    expect(reviewStatus(emergency, 'low', et('2026-12-31 00:00'))).toBe('overdue');
  });

  it('records whether a review was on time', () => {
    const onTime = {
      ...emergency,
      review: { at: et('2026-12-30 16:00'), by: 'rokoye' as const, findings: '', actions: '' },
    };
    const late = {
      ...emergency,
      review: { at: et('2026-12-31 09:00'), by: 'rokoye' as const, findings: '', actions: '' },
    };
    expect(reviewStatus(onTime, 'low', et('2027-01-10 00:00'))).toBe('done');
    expect(reviewStatus(late, 'low', et('2027-01-10 00:00'))).toBe('done_late');
  });

  it('waits for implementation, and is not required for clean low-risk work', () => {
    expect(reviewStatus(mk({ type: 'emergency' }), 'low', 0)).toBe('not_yet');
    expect(reviewStatus(mk({ implementation: impl(0) }), 'low', 0)).toBe('not_required');
  });
});
