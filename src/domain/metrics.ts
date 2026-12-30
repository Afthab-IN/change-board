/**
 * Change metrics. Only implemented changes count towards rates (a cancelled or rejected change never
 * touched production). Months are Eastern calendar months of when the work finished, so a change that
 * ends at 22:00 on 30 June in Asheville counts in June even though it is 1 July in UTC.
 */
import { SYSTEMS, type SystemId } from './org';
import { riskOf } from './policy';
import { reviewStatus } from './review';
import { DAY, monthKeyOf } from './time';
import type { Change, ChangeType } from './types';

export interface Rates {
  implemented: number;
  successful: number;
  issues: number;
  failed: number;
  rolledBack: number;
  emergency: number;
  /** Share of implemented changes that went in cleanly. */
  successRate: number;
  /** Share of implemented changes that failed (rolled back or fixed forward). */
  failedRate: number;
  emergencyRate: number;
  /** Mean days from submission to the start of the window, standard and normal changes. */
  meanLeadDays: number | undefined;
  medianLeadDays: number | undefined;
}

export interface MonthRow extends Rates {
  month: string;
}

export interface SystemRow {
  system: SystemId;
  implemented: number;
  failed: number;
  emergency: number;
  failedRate: number;
}

export interface ReviewCompliance {
  required: number;
  onTime: number;
  late: number;
  open: number;
  overdue: number;
}

export interface Metrics extends Rates {
  months: MonthRow[];
  systems: SystemRow[];
  byType: Record<ChangeType, number>;
  reviews: ReviewCompliance;
  cancelled: number;
  rejected: number;
}

const ratio = (n: number, d: number) => (d === 0 ? 0 : n / d);

export function median(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}

export function leadDays(c: Pick<Change, 'submittedAt' | 'window'>): number | undefined {
  return c.submittedAt === undefined ? undefined : (c.window.start - c.submittedAt) / DAY;
}

export function rates(changes: readonly Change[]): Rates {
  const done = changes.filter((c) => c.implementation);
  const count = (f: (c: Change) => boolean) => done.filter(f).length;
  const successful = count((c) => c.implementation?.outcome === 'successful');
  const issues = count((c) => c.implementation?.outcome === 'issues');
  const failed = count((c) => c.implementation?.outcome === 'failed');
  const leads = done
    .filter((c) => c.type !== 'emergency')
    .map(leadDays)
    .filter((d): d is number => d !== undefined);
  return {
    implemented: done.length,
    successful,
    issues,
    failed,
    rolledBack: count((c) => c.implementation?.rolledBack === true),
    emergency: count((c) => c.type === 'emergency'),
    successRate: ratio(successful, done.length),
    failedRate: ratio(failed, done.length),
    emergencyRate: ratio(
      count((c) => c.type === 'emergency'),
      done.length,
    ),
    meanLeadDays: leads.length ? leads.reduce((s, d) => s + d, 0) / leads.length : undefined,
    medianLeadDays: median(leads),
  };
}

/** Every `YYYY-MM` from `from` to `to` inclusive. */
export function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number) as [number, number];
  const [ty, tm] = to.split('-').map(Number) as [number, number];
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    if (m === 12) {
      y++;
      m = 1;
    } else m++;
  }
  return out;
}

export const monthOf = (c: Change): string | undefined =>
  c.implementation ? monthKeyOf(c.implementation.end) : undefined;

export function computeMetrics(
  all: readonly Change[],
  opts: { from: string; to: string; now: number },
): Metrics {
  const inRange = (month: string | undefined) =>
    month !== undefined && month >= opts.from && month <= opts.to;
  const done = all.filter((c) => inRange(monthOf(c)));
  const months = monthRange(opts.from, opts.to).map((month) => ({
    month,
    ...rates(done.filter((c) => monthOf(c) === month)),
  }));
  const systems: SystemRow[] = SYSTEMS.map((s) => {
    const mine = done.filter((c) => c.systems.includes(s.id));
    const failed = mine.filter((c) => c.implementation?.outcome === 'failed').length;
    return {
      system: s.id,
      implemented: mine.length,
      failed,
      emergency: mine.filter((c) => c.type === 'emergency').length,
      failedRate: ratio(failed, mine.length),
    };
  }).sort((a, b) => b.implemented - a.implemented || a.system.localeCompare(b.system));
  const reviews: ReviewCompliance = { required: 0, onTime: 0, late: 0, open: 0, overdue: 0 };
  for (const c of done) {
    const st = reviewStatus(c, riskOf(c).band, opts.now);
    if (st === 'not_required' || st === 'not_yet') continue;
    reviews.required++;
    if (st === 'done') reviews.onTime++;
    else if (st === 'done_late') reviews.late++;
    else if (st === 'overdue') reviews.overdue++;
    else reviews.open++;
  }
  // Cancelled and rejected changes are counted by the month their window would have started.
  const windowInRange = (c: Change) => inRange(monthKeyOf(c.window.start));
  return {
    ...rates(done),
    months,
    systems,
    byType: {
      standard: done.filter((c) => c.type === 'standard').length,
      normal: done.filter((c) => c.type === 'normal').length,
      emergency: done.filter((c) => c.type === 'emergency').length,
    },
    reviews,
    cancelled: all.filter((c) => c.status === 'cancelled' && windowInRange(c)).length,
    rejected: all.filter((c) => c.status === 'rejected' && windowInRange(c)).length,
  };
}

export const percent = (r: number, digits = 1) => `${(r * 100).toFixed(digits)}%`;
