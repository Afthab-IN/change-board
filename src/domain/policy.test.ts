import { describe, expect, it } from 'vitest';
import { blackoutsBetween } from './calendar';
import {
  approvalState,
  assess,
  cannotApprove,
  leadTimeOf,
  requiredApprovals,
  requiredLeadDays,
  riskOf,
  standardIssues,
  validateForSubmit,
} from './policy';
import { mk, win, et } from './testkit';
import type { Approval } from './types';

const keys = (c: Parameters<typeof requiredApprovals>[0], band: 'low' | 'medium' | 'high' = 'low') =>
  requiredApprovals(c, band).map((r) => `${r.key}=${r.candidates.join('|')}`);

describe('required approvals', () => {
  it('needs none for a standard change: the template is the approval', () => {
    expect(requiredApprovals(mk({ type: 'standard' }), 'low')).toEqual([]);
  });

  it('needs the change manager, a peer reviewer and the owner for a simple normal change', () => {
    const c = mk({ systems: ['payroll'], implementer: 'tlindqvist', requester: 'dferreira' });
    expect(keys(c)).toEqual([
      'change_manager=rokoye',
      'technical_reviewer=rokoye|icastellanos',
      'system_owner:dferreira=dferreira',
    ]);
  });

  it('adds clinical operations for clinical systems, security for controls or PHI, and the COO for high risk', () => {
    const c = mk({ systems: ['ehr'], answers: { ...mk().answers, phi: 'yes' } });
    expect(keys(c, 'high')).toEqual([
      'change_manager=rokoye',
      'technical_reviewer=rokoye|icastellanos',
      'system_owner:narinze=narinze',
      'clinical_ops=lbrooks',
      'security_privacy=spark',
      'executive=gwhitcombe',
    ]);
  });

  it('asks clinical operations about any clinical downtime, even on a non-clinical system', () => {
    const c = mk({ systems: ['fw'], answers: { ...mk().answers, downtime: 'lt15' } });
    expect(keys(c)).toContain('clinical_ops=lbrooks');
  });

  it('groups systems by owner so each owner signs once', () => {
    const c = mk({ systems: ['fw', 'dns', 'voip'], implementer: 'icastellanos' });
    expect(keys(c).filter((k) => k.startsWith('system_owner'))).toEqual([
      'system_owner:rokoye=rokoye',
      'system_owner:lbrooks=lbrooks',
    ]);
  });

  it('never lets the implementer review their own work', () => {
    const c = mk({ systems: ['backup'], implementer: 'icastellanos' });
    expect(requiredApprovals(c, 'low').find((r) => r.role === 'technical_reviewer')?.candidates).toEqual([
      'rokoye',
      'tlindqvist',
    ]);
  });

  it('hands the change manager role to the COO when the change manager is doing or requesting the work', () => {
    const doing = mk({ systems: ['fw'], implementer: 'rokoye', requester: 'icastellanos' });
    const r = requiredApprovals(doing, 'low');
    expect(r.find((x) => x.key === 'change_manager')?.candidates).toEqual(['gwhitcombe']);
    // She also owns the firewall, so the COO signs for the owner too.
    expect(r.find((x) => x.key === 'system_owner:rokoye')?.candidates).toEqual(['gwhitcombe']);
    const asking = mk({ systems: ['backup'], requester: 'rokoye' });
    expect(requiredApprovals(asking, 'low').find((x) => x.key === 'change_manager')?.candidates).toEqual([
      'gwhitcombe',
    ]);
  });

  it('runs emergencies through the ECAB: no peer review, clinical rep or COO, but security still signs', () => {
    const c = mk({ type: 'emergency', systems: ['m365'], answers: { ...mk().answers, security: 'yes' } });
    expect(keys(c, 'high')).toEqual([
      'change_manager=rokoye',
      'system_owner:rokoye=rokoye',
      'security_privacy=spark',
    ]);
  });
});

describe('approval state', () => {
  const approve = (key: string, by: Approval['by'], role: Approval['role'] = 'change_manager'): Approval => ({
    key,
    role,
    by,
    at: 0,
    decision: 'approved',
  });

  it('is complete when every required approval is in from at least two people', () => {
    const c = mk({ systems: ['payroll'], requester: 'dferreira', status: 'awaiting_approval' });
    expect(approvalState(c, 'low').complete).toBe(false);
    c.approvals = [approve('change_manager', 'rokoye'), approve('technical_reviewer', 'icastellanos')];
    expect(approvalState(c, 'low').pending.map((p) => p.key)).toEqual(['system_owner:dferreira']);
    c.approvals.push(approve('system_owner:dferreira', 'dferreira', 'system_owner'));
    expect(approvalState(c, 'low')).toMatchObject({ complete: true, distinctApprovers: 3 });
  });

  it('needs two different people even if one person can hold every role', () => {
    const c = mk({ systems: ['fw'], implementer: 'icastellanos', status: 'awaiting_approval' });
    c.approvals = [
      approve('change_manager', 'rokoye'),
      approve('technical_reviewer', 'rokoye', 'technical_reviewer'),
      approve('system_owner:rokoye', 'rokoye', 'system_owner'),
    ];
    const s = approvalState(c, 'low');
    expect(s.pending).toEqual([]);
    expect(s.distinctApprovers).toBe(1);
    expect(s.complete).toBe(false);
  });

  it('adds a second IT reviewer to an emergency where one person holds every role', () => {
    const c = mk({ type: 'emergency', systems: ['dns'], implementer: 'icastellanos' });
    expect(keys(c)).toEqual([
      'change_manager=rokoye',
      'system_owner:rokoye=rokoye',
      'technical_reviewer=tlindqvist',
    ]);
    expect(requiredApprovals(c, 'low').at(-1)?.reason).toBe(
      'Renata Okoye holds every other role, so a second person in IT reviews.',
    );
  });

  it('ignores a signature from someone who is not eligible', () => {
    const c = mk({ systems: ['payroll'], requester: 'dferreira', status: 'awaiting_approval' });
    c.approvals = [approve('change_manager', 'spark')];
    expect(approvalState(c, 'low').approved).toEqual([]);
  });

  it('is never complete once rejected', () => {
    const c = mk({ systems: ['payroll'], requester: 'dferreira' });
    c.approvals = [
      approve('change_manager', 'rokoye'),
      approve('technical_reviewer', 'icastellanos'),
      approve('system_owner:dferreira', 'dferreira'),
      { ...approve('system_owner:dferreira', 'dferreira'), decision: 'rejected', note: 'No' },
    ];
    expect(approvalState(c, 'low').complete).toBe(false);
  });

  it('explains why someone cannot sign', () => {
    const c = mk({ systems: ['payroll'], requester: 'dferreira', status: 'awaiting_approval' });
    const [cm] = requiredApprovals(c, 'low');
    expect(cannotApprove(c, cm!, 'tlindqvist')).toBe('Nobody can approve a change they are implementing.');
    expect(cannotApprove(c, cm!, 'spark')).toBe('Only Renata Okoye can sign as change manager.');
    expect(cannotApprove(c, cm!, 'rokoye')).toBeUndefined();
    c.approvals = [approve('change_manager', 'rokoye')];
    expect(cannotApprove(c, cm!, 'rokoye')).toBe('Already approved.');
    expect(cannotApprove({ ...c, status: 'scheduled' }, cm!, 'rokoye')).toMatch(/not waiting/);
  });
});

describe('lead time', () => {
  it('asks for 3 business days of notice, 5 for high risk, and none for standard or emergency', () => {
    expect(requiredLeadDays('normal', 'low')).toBe(3);
    expect(requiredLeadDays('normal', 'high')).toBe(5);
    expect(requiredLeadDays('standard', 'high')).toBe(0);
    expect(requiredLeadDays('emergency', 'high')).toBe(0);
  });

  it('counts business days from submission to the window, skipping holidays', () => {
    const c = mk({ submittedAt: et('2026-12-28 10:00'), window: win('2027-01-04 19:00', 60) });
    expect(leadTimeOf(c, 'medium', 0)).toEqual({ businessDays: 4, required: 3, late: false });
    expect(leadTimeOf(c, 'high', 0)).toEqual({ businessDays: 4, required: 5, late: true });
  });

  it('measures an unsubmitted draft from now', () => {
    const c = mk({ submittedAt: undefined, window: win('2027-01-04 19:00', 60) });
    expect(leadTimeOf(c, 'low', et('2026-12-31 09:00')).businessDays).toBe(1);
  });
});

describe('standard change eligibility', () => {
  const std = (over: Parameters<typeof mk>[0]) =>
    mk({
      type: 'standard',
      templateId: 'STD-03',
      systems: ['print'],
      sites: ['CLT'],
      window: win('2027-01-11 18:30', 60),
      ...over,
    });

  it('accepts a change inside the template', () => {
    const c = std({});
    expect(standardIssues(c, riskOf(c))).toEqual([]);
  });

  it('refuses a change outside the template, each reason spelled out', () => {
    const c = std({
      systems: ['print', 'wifi'],
      sites: ['CLT', 'AVL'],
      window: win('2027-01-11 16:00', 180),
    });
    const issues = standardIssues(c, riskOf(c));
    expect(issues).toEqual([
      'STD-03 covers Printers and label printers only, not Clinic Wi-Fi.',
      'The window is 3h; STD-03 allows 2h.',
      'STD-03 covers one site at a time, not 2.',
      'STD-03 must be done outside opening hours.',
    ]);
  });

  it('refuses a change that scores above the template ceiling', () => {
    const c = std({ answers: { ...mk().answers, testing: 'none', backout: 'hard' } });
    expect(standardIssues(c, riskOf(c))[0]).toMatch(
      /^Risk works out high \(10 points\); STD-03 allows low only\.$/,
    );
  });

  it('asks for a template when none is picked', () => {
    const c = std({ templateId: undefined });
    expect(standardIssues(c, riskOf(c))).toEqual(['Pick a template from the standard change catalogue.']);
  });
});

describe('submission checks', () => {
  const now = et('2027-01-02 10:00');

  it('passes a complete normal change', () => {
    expect(validateForSubmit(mk(), now)).toEqual({});
  });

  it('requires a backout plan, test evidence and a future window', () => {
    const e = validateForSubmit(
      mk({ backoutPlan: 'n/a', testEvidence: '', window: win('2027-01-01 19:00', 60) }),
      now,
    );
    expect(Object.keys(e).sort()).toEqual(['backoutPlan', 'testEvidence', 'window']);
  });

  it('rejects backwards and overlong windows', () => {
    expect(
      validateForSubmit(mk({ window: { start: et('2027-02-03 19:00'), end: et('2027-02-03 18:00') } }), now)
        .window,
    ).toMatch(/end after it starts/);
    expect(validateForSubmit(mk({ window: win('2027-02-03 19:00', 13 * 60) }), now).window).toMatch(/split/);
  });

  it('requires an incident and a reason for an emergency, but allows a window that already started', () => {
    const e = validateForSubmit(
      mk({ type: 'emergency', window: win('2027-01-02 09:00', 60), testEvidence: '' }),
      now,
    );
    expect(Object.keys(e).sort()).toEqual(['incident', 'justification']);
    const ok = validateForSubmit(
      mk({
        type: 'emergency',
        window: win('2027-01-02 09:00', 60),
        incident: 'INC-2301',
        justification: 'Clinics cannot reach ChartWell at all.',
      }),
      now,
    );
    expect(ok).toEqual({});
  });

  it('requires a template for a standard change', () => {
    expect(validateForSubmit(mk({ type: 'standard' }), now).templateId).toBeDefined();
  });
});

describe('assessment', () => {
  it('splits conflicts into blockers and warnings', () => {
    const blackouts = blackoutsBetween('2026-12-01', '2027-01-31');
    const c = mk({
      systems: ['wifi'],
      sites: ['AVL'],
      window: win('2027-01-09 09:00', 120),
      status: 'awaiting_approval',
    });
    const a = assess(c, [c], blackouts, et('2026-12-30 09:30'));
    expect(a.blockers.map((b) => b.kind)).toEqual(['blackout']);
    expect(a.warnings.map((b) => b.kind)).toEqual(['clinic_hours']);
    expect(a.risk.lines.find((l) => l.question.startsWith('Will staff notice'))?.answer).toBe(
      'Yes, during opening hours',
    );
  });

  it('drops conflicts for a cancelled change, which no longer holds a window', () => {
    const blackouts = blackoutsBetween('2026-12-01', '2027-01-31');
    const c = mk({ status: 'cancelled', systems: ['wifi'], window: win('2027-01-09 09:00', 120) });
    expect(assess(c, [c], blackouts, 0).conflicts).toEqual([]);
  });
});
