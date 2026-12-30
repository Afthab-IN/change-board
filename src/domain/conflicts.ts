/**
 * Conflict detection. A change window is checked against every other live change (same system, or a
 * system it depends on or that depends on it), against blackout periods, and against the opening hours
 * of the sites it affects. Every conflict carries a plain-English explanation for the CAB.
 */
import { blackoutCovers, holidayOn, type Blackout } from './calendar';
import { dependencyPath, describePath, siteById, systemById, type SiteId, type SystemId } from './org';
import {
  addDays,
  dateKeyOf,
  formatClock,
  formatDay,
  formatDuration,
  intersection,
  overlaps,
  parseDateKey,
  startOfLocalDay,
  weekdayOf,
  zoneAbbrev,
  zonedToUtc,
  type Interval,
} from './time';
import type { Change } from './types';

export type ConflictKind = 'same_system' | 'dependency' | 'blackout' | 'clinic_hours';
export type Severity = 'blocker' | 'warning';

export interface Conflict {
  kind: ConflictKind;
  severity: Severity;
  title: string;
  detail: string;
  overlap: Interval;
  otherId?: string;
  blackoutId?: string;
  systems: SystemId[];
}

export const KIND_LABEL: Record<ConflictKind, string> = {
  same_system: 'Same system',
  dependency: 'Dependent system',
  blackout: 'Blackout',
  clinic_hours: 'Opening hours',
};

/** Changes that still occupy their window: anything submitted that was not rejected or cancelled. */
export function occupiesWindow(c: Pick<Change, 'status'>): boolean {
  return c.status !== 'draft' && c.status !== 'rejected' && c.status !== 'cancelled';
}

function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function describeSpan(w: Interval): string {
  const wholeDays =
    w.start === startOfLocalDay(dateKeyOf(w.start)) && w.end === startOfLocalDay(dateKeyOf(w.end));
  if (wholeDays) {
    const last = dateKeyOf(w.end - 1);
    return last === dateKeyOf(w.start)
      ? `${formatDay(w.start)}, all day`
      : `${formatDay(w.start)} to ${formatDay(w.end - 1)}, all day`;
  }
  const sameDay = dateKeyOf(w.start) === dateKeyOf(w.end - 1);
  return sameDay
    ? `${formatDay(w.start)}, ${formatClock(w.start)} to ${formatClock(w.end)} ${zoneAbbrev(w.start)}`
    : `${formatDay(w.start)}, ${formatClock(w.start)} to ${formatDay(w.end)}, ${formatClock(w.end)} ${zoneAbbrev(w.end)}`;
}

export interface SiteOverlap {
  site: SiteId;
  minutes: number;
  intervals: Interval[];
}

/**
 * The parts of a window that fall inside each site's opening hours, evaluated on the site's own wall
 * clock (so 12:00 UTC is 07:00 in New York in January but 08:00 in July). Sites are closed on holidays.
 */
export function openingHoursOverlap(window: Interval, sites: readonly SiteId[]): SiteOverlap[] {
  const out: SiteOverlap[] = [];
  for (const id of sites) {
    const site = siteById(id);
    const intervals: Interval[] = [];
    const first = addDays(dateKeyOf(window.start, site.tz), -1);
    const last = dateKeyOf(window.end, site.tz);
    for (let d = first; d <= last; d = addDays(d, 1)) {
      if (holidayOn(d)) continue;
      const wd = weekdayOf(d);
      for (const h of site.hours.filter((x) => x.weekday === wd)) {
        const p = parseDateKey(d);
        const open = zonedToUtc({ ...p, hour: Math.floor(h.open / 60), minute: h.open % 60 }, site.tz);
        const close = zonedToUtc({ ...p, hour: Math.floor(h.close / 60), minute: h.close % 60 }, site.tz);
        const hit = intersection(window, { start: open, end: close });
        if (hit) intervals.push(hit);
      }
    }
    const minutes = intervals.reduce((s, i) => s + (i.end - i.start) / 60_000, 0);
    if (minutes > 0) out.push({ site: id, minutes, intervals });
  }
  return out;
}

export function userFacingSystems(systems: readonly SystemId[]): SystemId[] {
  return systems.filter((s) => systemById(s).userFacing);
}

/** Whether staff will notice the window: not at all, outside opening hours, or during them. */
export function userImpactOf(
  change: Pick<Change, 'systems' | 'sites' | 'window'>,
): 'none' | 'after_hours' | 'clinic_hours' {
  if (userFacingSystems(change.systems).length === 0) return 'none';
  return openingHoursOverlap(change.window, change.sites).length > 0 ? 'clinic_hours' : 'after_hours';
}

type ConflictSubject = Pick<Change, 'id' | 'type' | 'systems' | 'sites' | 'window'>;

export function detectConflicts(
  change: ConflictSubject,
  others: readonly Pick<Change, 'id' | 'status' | 'systems' | 'window' | 'title'>[],
  blackouts: readonly Blackout[],
): Conflict[] {
  const out: Conflict[] = [];
  const w = change.window;

  for (const o of others) {
    if (o.id === change.id || !occupiesWindow(o) || !overlaps(w, o.window)) continue;
    const overlap = intersection(w, o.window) as Interval;
    const shared = change.systems.filter((s) => o.systems.includes(s));
    if (shared.length > 0) {
      out.push({
        kind: 'same_system',
        severity: 'blocker',
        title: `Same system as ${o.id}`,
        detail: `${o.id} (${o.title}) also works on ${listNames(shared.map((s) => systemById(s).name))} during ${describeSpan(overlap)}. If something breaks nobody can tell which change caused it, and backing one out could undo the other.`,
        overlap,
        otherId: o.id,
        systems: shared,
      });
      continue;
    }
    let best: { path: SystemId[]; mine: SystemId; theirs: SystemId } | undefined;
    for (const mine of change.systems) {
      for (const theirs of o.systems) {
        const path = dependencyPath(mine, theirs) ?? dependencyPath(theirs, mine);
        if (path && (!best || path.length < best.path.length)) best = { path, mine, theirs };
      }
    }
    if (best) {
      out.push({
        kind: 'dependency',
        severity: 'warning',
        title: `Overlaps ${o.id} on a dependent system`,
        detail: `${describePath(best.path)}. ${o.id} (${o.title}) works on ${systemById(best.theirs).name} while this change works on ${systemById(best.mine).name}, during ${describeSpan(overlap)}. Test results from either change cannot be trusted until both are finished.`,
        overlap,
        otherId: o.id,
        systems: [best.mine, best.theirs],
      });
    }
  }

  for (const b of blackouts) {
    if (!overlaps(w, b)) continue;
    const covered = change.systems
      .map((s) => ({ s, why: blackoutCovers(b, s) }))
      .filter((x): x is { s: SystemId; why: string } => x.why !== undefined);
    if (covered.length === 0) continue;
    const overlap = intersection(w, b) as Interval;
    const emergency = change.type === 'emergency';
    out.push({
      kind: 'blackout',
      severity: emergency ? 'warning' : 'blocker',
      title: b.name,
      detail: `The window falls inside a blackout: ${b.name}, ${describeSpan(b)}. ${covered
        .map((c) => c.why)
        .join(
          '. ',
        )}. ${b.reason}${emergency ? ' An emergency change may go ahead with ECAB approval.' : ' Move the window.'}`,
      overlap,
      blackoutId: b.id,
      systems: covered.map((c) => c.s),
    });
  }

  const facing = userFacingSystems(change.systems);
  if (facing.length > 0) {
    const hits = openingHoursOverlap(w, change.sites);
    if (hits.length > 0) {
      const span = {
        start: Math.min(...hits.flatMap((h) => h.intervals.map((i) => i.start))),
        end: Math.max(...hits.flatMap((h) => h.intervals.map((i) => i.end))),
      };
      const longest = Math.max(...hits.map((h) => h.minutes));
      out.push({
        kind: 'clinic_hours',
        severity: 'warning',
        title: 'During opening hours',
        detail: `Staff at ${listNames(hits.map((h) => siteById(h.site).name))} use ${listNames(
          facing.map((s) => systemById(s).name),
        )} and ${hits.length === 1 ? 'that site is' : 'those sites are'} open for ${formatDuration(
          longest * 60_000,
        )} of the window (${describeSpan(span)}). Plan for staff impact or move the work outside opening hours.`,
        overlap: span,
        systems: facing,
      });
    }
  }

  const order: Record<ConflictKind, number> = { same_system: 0, blackout: 1, dependency: 2, clinic_hours: 3 };
  return out.sort(
    (a, b) =>
      (a.severity === b.severity ? 0 : a.severity === 'blocker' ? -1 : 1) ||
      order[a.kind] - order[b.kind] ||
      a.overlap.start - b.overlap.start,
  );
}
