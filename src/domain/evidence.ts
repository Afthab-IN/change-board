/**
 * Audit evidence: the numbers an auditor asks for when testing change management controls, computed
 * from the same records the CAB works from.
 */
import { monthOf } from './metrics';
import { approvalState, riskOf } from './policy';
import { reviewStatus } from './review';
import type { Change } from './types';

export interface Evidence {
  implemented: number;
  /** Standard and normal changes whose approvals were all in before work started. */
  approvedBeforeStart: number;
  approvalSample: number;
  /** Emergency changes approved by the ECAB (during or after) and tied to an incident. */
  emergencyWithEcab: number;
  emergencies: number;
  withBackout: number;
  withTestEvidence: number;
  testSample: number;
  securityChanges: number;
  securityReviewed: number;
  reviewsRequired: number;
  reviewsOnTime: number;
  reviewsLate: number;
  reviewsOpen: number;
  /** Implemented changes where the implementer also signed an approval. Should be zero. */
  selfApproved: number;
}

export function computeEvidence(all: readonly Change[], from: string, to: string, now: number): Evidence {
  const done = all.filter((c) => {
    const m = monthOf(c);
    return m !== undefined && m >= from && m <= to;
  });
  const e: Evidence = {
    implemented: done.length,
    approvedBeforeStart: 0,
    approvalSample: 0,
    emergencyWithEcab: 0,
    emergencies: 0,
    withBackout: 0,
    withTestEvidence: 0,
    testSample: 0,
    securityChanges: 0,
    securityReviewed: 0,
    reviewsRequired: 0,
    reviewsOnTime: 0,
    reviewsLate: 0,
    reviewsOpen: 0,
    selfApproved: 0,
  };
  for (const c of done) {
    const band = riskOf(c).band;
    const state = approvalState(c, band);
    const startedAt = c.implementation?.start ?? c.window.start;
    if (c.type === 'emergency') {
      e.emergencies++;
      if (state.complete && /^INC-\d+$/.test(c.incident ?? '')) e.emergencyWithEcab++;
    } else {
      e.approvalSample++;
      const inTime = c.approvals.filter((a) => a.decision === 'approved').every((a) => a.at <= startedAt);
      if (state.complete && inTime) e.approvedBeforeStart++;
      e.testSample++;
      if (c.testEvidence.trim().length >= 10) e.withTestEvidence++;
    }
    if (c.backoutPlan.trim().length >= 20) e.withBackout++;
    if (c.answers.security === 'yes' || c.answers.phi === 'yes') {
      e.securityChanges++;
      if (
        c.type === 'standard' ||
        c.approvals.some((a) => a.role === 'security_privacy' && a.decision === 'approved')
      )
        e.securityReviewed++;
    }
    if (c.approvals.some((a) => a.by === c.implementer)) e.selfApproved++;
    const st = reviewStatus(c, band, now);
    if (st !== 'not_required' && st !== 'not_yet') {
      e.reviewsRequired++;
      if (st === 'done') e.reviewsOnTime++;
      else if (st === 'done_late') e.reviewsLate++;
      else e.reviewsOpen++;
    }
  }
  return e;
}

export interface ControlRow {
  framework: string;
  control: string;
  asks: string;
  evidence: (e: Evidence) => string;
}

export const CONTROLS: ControlRow[] = [
  {
    framework: 'SOC 2 (2017 TSC)',
    control: 'CC8.1 Change management',
    asks: 'Changes to infrastructure, data, software and procedures are authorised, designed, documented, tested, approved and implemented.',
    evidence: (e) =>
      `${e.approvedBeforeStart} of ${e.approvalSample} standard and normal changes approved before work started; ${e.withTestEvidence} of ${e.testSample} with test evidence; ${e.withBackout} of ${e.implemented} with a backout plan; ${e.selfApproved} approved by their own implementer.`,
  },
  {
    framework: 'ISO/IEC 27001:2022',
    control: 'A.8.32 Change management',
    asks: 'Changes to information processing facilities and information systems are subject to change management procedures.',
    evidence: (e) =>
      `Written procedure (Policy page) applied to all ${e.implemented} changes: risk scored, conflict-checked against other work, blackouts and opening hours, and approved by role. ${e.emergencyWithEcab} of ${e.emergencies} emergency changes approved by the ECAB against an incident.`,
  },
  {
    framework: 'ISO/IEC 27001:2022',
    control: 'A.5.37 Documented operating procedures; A.8.9 Configuration management',
    asks: 'Operating procedures are documented, and configurations are managed and reviewed.',
    evidence: () =>
      'The standard change catalogue documents ten repeatable procedures with their limits, backout and test steps. Every use is logged against its template.',
  },
  {
    framework: 'HIPAA Security Rule',
    control: '164.308(a)(8) Evaluation',
    asks: 'Evaluate security safeguards in response to environmental or operational changes affecting the security of ePHI.',
    evidence: (e) =>
      `${e.securityReviewed} of ${e.securityChanges} changes to a security control or a system holding ePHI evaluated by the privacy and security officer (or pre-approved as a standard change). ${e.reviewsOnTime + e.reviewsLate} post-implementation reviews record what changed and what was learned.`,
  },
  {
    framework: 'HIPAA Security Rule',
    control: '164.308(a)(1)(ii)(B) Risk management; 164.316(b)(1) Documentation',
    asks: 'Implement measures that reduce risk to a reasonable level, and keep records of actions and assessments.',
    evidence: (e) =>
      `Each change carries its risk score, approvals and history. Reviews: ${e.reviewsOnTime} on time, ${e.reviewsLate} late, ${e.reviewsOpen} open, of ${e.reviewsRequired} required.`,
  },
];
