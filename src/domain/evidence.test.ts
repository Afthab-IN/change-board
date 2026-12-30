import { describe, expect, it } from 'vitest';
import { computeEvidence, CONTROLS } from './evidence';
import { DEMO_NOW, HISTORY_FROM, HISTORY_TO, seedChanges } from './seed';
import { et, mk } from './testkit';
import type { Approval, Change } from './types';

const done = (over: Partial<Change>): Change => {
  const end = et('2026-10-05 20:00');
  return mk({
    status: 'completed',
    window: { start: end - 3600_000, end },
    implementation: {
      start: end - 3600_000,
      end,
      outcome: 'successful',
      rolledBack: false,
      notes: '',
      by: 'tlindqvist',
    },
    ...over,
  });
};
const ok = (key: string, role: Approval['role'], by: Approval['by'], at: number): Approval => ({
  key,
  role,
  by,
  at,
  decision: 'approved',
});

describe('audit evidence', () => {
  it('counts a normal change as approved in time only if every signature predates the work', () => {
    const before = et('2026-10-01 10:00');
    const after = et('2026-10-06 10:00');
    const base = {
      systems: ['payroll' as const],
      requester: 'dferreira' as const,
      implementer: 'tlindqvist' as const,
    };
    const good = done({
      ...base,
      approvals: [
        ok('change_manager', 'change_manager', 'rokoye', before),
        ok('technical_reviewer', 'technical_reviewer', 'icastellanos', before),
        ok('system_owner:dferreira', 'system_owner', 'dferreira', before),
      ],
    });
    const late = done({
      ...base,
      approvals: [
        ok('change_manager', 'change_manager', 'rokoye', before),
        ok('technical_reviewer', 'technical_reviewer', 'icastellanos', before),
        ok('system_owner:dferreira', 'system_owner', 'dferreira', after),
      ],
    });
    const e = computeEvidence([good, late], '2026-10', '2026-10', DEMO_NOW);
    expect([e.approvedBeforeStart, e.approvalSample]).toEqual([1, 2]);
  });

  it('flags an implementer who approved their own change', () => {
    const c = done({ approvals: [ok('change_manager', 'change_manager', 'tlindqvist', 0)] });
    expect(computeEvidence([c], '2026-10', '2026-10', DEMO_NOW).selfApproved).toBe(1);
  });

  it('shows the seeded history passing its own controls', () => {
    const e = computeEvidence(seedChanges(), HISTORY_FROM, HISTORY_TO, DEMO_NOW);
    expect(e.approvedBeforeStart).toBe(e.approvalSample);
    expect(e.withBackout).toBe(e.implemented);
    expect(e.selfApproved).toBe(0);
    expect(e.emergencyWithEcab).toBe(e.emergencies);
    expect(e.securityReviewed).toBe(e.securityChanges);
    expect(e.reviewsLate).toBeGreaterThan(0);
    for (const row of CONTROLS) expect(row.evidence(e)).not.toMatch(/undefined|NaN/);
  });
});
