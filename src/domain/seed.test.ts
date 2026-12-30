import { describe, expect, it } from 'vitest';
import { computeMetrics } from './metrics';
import { SITES, PEOPLE, SYSTEM_IDS } from './org';
import { assess, templateById } from './policy';
import { reviewStatus } from './review';
import { DEMO_NOW, HISTORY_FROM, HISTORY_TO, seedBlackouts, seedChanges } from './seed';
import { formatDateTime } from './time';

const all = seedChanges();
const blackouts = seedBlackouts();
const byTitle = (t: string) => {
  const c = all.find((x) => x.title.startsWith(t));
  if (!c) throw new Error(`no change titled ${t}`);
  return c;
};
const check = (t: string) => assess(byTitle(t), all, blackouts, DEMO_NOW);

describe('seed data', () => {
  it('is the same every time', () => {
    expect(seedChanges()).toEqual(all);
  });

  it('runs on a fixed demo clock: Wednesday 30 December 2026, 09:30 Eastern', () => {
    expect(formatDateTime(DEMO_NOW)).toBe('Wed 30 Dec 2026, 09:30');
  });

  it('holds about 120 past changes over nine months and about 15 ahead', () => {
    const past = all.filter((c) => c.window.start < DEMO_NOW);
    const ahead = all.filter((c) => c.window.start >= DEMO_NOW || c.status === 'in_progress');
    expect(past.length).toBeGreaterThanOrEqual(115);
    expect(past.length).toBeLessThanOrEqual(130);
    expect(ahead.length).toBeGreaterThanOrEqual(14);
    const months = new Set(past.map((c) => new Date(c.window.start).toISOString().slice(0, 7)));
    expect(months.size).toBe(9);
  });

  it('numbers changes in the order they were raised, without gaps', () => {
    expect(all.map((c) => c.id)).toEqual(all.map((_, i) => `CHG-${1001 + i}`));
    for (let i = 1; i < all.length; i++)
      expect(all[i]!.createdAt).toBeGreaterThanOrEqual(all[i - 1]!.createdAt);
  });

  it('uses only known people, sites, systems and templates', () => {
    const people = new Set(PEOPLE.map((p) => p.id));
    const sites = new Set(SITES.map((s) => s.id));
    for (const c of all) {
      expect(people.has(c.requester) && people.has(c.implementer)).toBe(true);
      expect(c.sites.every((s) => sites.has(s))).toBe(true);
      expect(c.systems.every((s) => SYSTEM_IDS.includes(s))).toBe(true);
      if (c.type === 'standard') expect(templateById(c.templateId)).toBeDefined();
      for (const a of c.approvals) expect(people.has(a.by)).toBe(true);
    }
  });

  it('never has anyone approve their own work', () => {
    for (const c of all) for (const a of c.approvals) expect(a.by).not.toBe(c.implementer);
  });

  it('only finished changes have an outcome, and every past approved change was implemented', () => {
    for (const c of all) {
      expect(Boolean(c.implementation)).toBe(c.status === 'completed');
      if (c.window.end < DEMO_NOW && ['scheduled', 'in_progress', 'awaiting_approval'].includes(c.status))
        throw new Error(`${c.id} is in the past but still ${c.status}`);
    }
  });

  it('had no blockers on any past standard or normal change: the history obeys the rules', () => {
    for (const c of all.filter((x) => x.status === 'completed' && x.type !== 'emergency')) {
      const a = assess(c, all, blackouts, DEMO_NOW);
      expect(a.blockers.map((b) => `${c.id} ${b.title}`)).toEqual([]);
      expect(a.standardIssues.map((s) => `${c.id} ${s}`)).toEqual([]);
    }
  });

  it('has realistic failures, rollbacks and emergencies, each reviewed', () => {
    const m = computeMetrics(all, { from: HISTORY_FROM, to: HISTORY_TO, now: DEMO_NOW });
    expect(m.failed).toBeGreaterThanOrEqual(6);
    expect(m.rolledBack).toBeGreaterThanOrEqual(5);
    expect(m.emergency).toBeGreaterThanOrEqual(5);
    expect(m.failedRate).toBeGreaterThan(0.04);
    expect(m.failedRate).toBeLessThan(0.12);
    for (const c of all.filter((x) => x.implementation?.outcome === 'failed')) {
      expect(c.implementation?.notes.length).toBeGreaterThan(30);
      expect(c.review, `${c.id} failed without a review`).toBeDefined();
    }
    for (const c of all.filter((x) => x.type === 'emergency')) expect(c.incident).toMatch(/^INC-\d+$/);
  });

  it('leaves one emergency review due today: the phishing clean-up from 22 December', () => {
    const c = byTitle('Emergency: block a phishing sender');
    expect(reviewStatus(c, 'high', DEMO_NOW)).toBe('due_today');
  });

  it('puts the planned conflicts on the board for the CAB to see', () => {
    expect(check('Firewall: replace the remote access VPN').blockers.map((b) => b.blackoutId)).toEqual([
      'BC-2026-12',
    ]);
    expect(check('Wi-Fi controller upgrade').blockers.map((b) => b.kind)).toEqual(['blackout']);
    expect(check('Wi-Fi controller upgrade').warnings.map((b) => b.kind)).toEqual(['clinic_hours']);
    expect(check('Microsoft 365: rename front desk').blockers.map((b) => b.kind)).toEqual(['same_system']);
    expect(check('Payroll: load the 2027 tax tables').blockers[0]?.blackoutId).toBe('PR-2027-01-15');
    expect(check('Wi-Fi: captive portal').blockers[0]?.title).toBe('Martin Luther King Jr. Day');
    expect(check('ChartWell EHR quarterly update 25.1').warnings.map((b) => b.kind)).toEqual(['dependency']);
    expect(check('ChartWell EHR quarterly update 25.1').risk.band).toBe('high');
  });

  it('has a change in progress right now', () => {
    const c = byTitle('Backup: keep Microsoft 365 mailbox backups');
    expect(c.status).toBe('in_progress');
    expect(c.window.start <= DEMO_NOW && DEMO_NOW < c.window.end).toBe(true);
  });

  it('contains no em dashes or double hyphens in any text', () => {
    const text = JSON.stringify(all);
    expect(text).not.toMatch(/\u2014|\u2013|--/);
  });

  it('records nothing after the demo clock', () => {
    for (const c of seedChanges()) {
      const times = [
        c.createdAt,
        c.submittedAt ?? 0,
        ...c.approvals.map((a) => a.at),
        ...c.log.map((l) => l.at),
        c.review?.at ?? 0,
        c.implementation?.end ?? 0,
      ];
      for (const t of times) expect(t, c.id).toBeLessThanOrEqual(DEMO_NOW);
    }
  });
});
