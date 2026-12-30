/** Post-implementation review: when it is required and when it is due. */
import { addBusinessDays } from './calendar';
import type { RiskBand } from './risk';
import { dateKeyOf, startOfLocalDay, addDays, type DateKey } from './time';
import type { Change } from './types';

export const REVIEW_BUSINESS_DAYS = 5;

export interface ReviewRequirement {
  required: boolean;
  reasons: string[];
}

export function reviewRequirement(
  change: Pick<Change, 'type' | 'implementation'>,
  band: RiskBand,
): ReviewRequirement {
  const reasons: string[] = [];
  if (change.type === 'emergency') reasons.push('Emergency change');
  if (change.implementation?.outcome === 'failed') reasons.push('The change failed');
  else if (change.implementation?.rolledBack) reasons.push('The change was rolled back');
  if (band === 'high' && change.type === 'normal') reasons.push('High risk');
  return { required: reasons.length > 0, reasons };
}

/**
 * The review is due by the end of the fifth business day after the work finished, counted on the
 * Eastern wall clock. Work that ends at 20:00 on Thursday 24 December (01:00 UTC on the 25th) counts
 * from the 24th, and Christmas Day and New Year's Day are skipped.
 */
export function reviewDueDate(implementationEnd: number): DateKey {
  return addBusinessDays(dateKeyOf(implementationEnd), REVIEW_BUSINESS_DAYS);
}

/** The instant the due date ends (midnight after it, Eastern). */
export function reviewDeadline(implementationEnd: number): number {
  return startOfLocalDay(addDays(reviewDueDate(implementationEnd), 1));
}

export type ReviewStatus =
  'not_required' | 'not_yet' | 'open' | 'due_today' | 'overdue' | 'done' | 'done_late';

export function reviewStatus(
  change: Pick<Change, 'type' | 'implementation' | 'review'>,
  band: RiskBand,
  now: number,
): ReviewStatus {
  if (!reviewRequirement(change, band).required) return 'not_required';
  if (!change.implementation) return 'not_yet';
  const deadline = reviewDeadline(change.implementation.end);
  if (change.review) return change.review.at < deadline ? 'done' : 'done_late';
  if (now >= deadline) return 'overdue';
  if (dateKeyOf(now) === reviewDueDate(change.implementation.end)) return 'due_today';
  return 'open';
}

export const REVIEW_LABEL: Record<ReviewStatus, string> = {
  not_required: 'Not required',
  not_yet: 'After implementation',
  open: 'Open',
  due_today: 'Due today',
  overdue: 'Overdue',
  done: 'Done on time',
  done_late: 'Done late',
};
