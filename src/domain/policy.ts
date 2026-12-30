/**
 * Change policy: the three change types, the standard change catalogue, who must approve what,
 * separation of duties, lead times and the checks a change must pass before it is submitted.
 */
import { businessDaysBetween, type Blackout } from './calendar';
import { detectConflicts, openingHoursOverlap, userImpactOf, type Conflict } from './conflicts';
import { IT_TEAM, nameOf, systemById, type PersonId, type SiteId, type SystemId } from './org';
import {
  BAND_LABEL,
  bandRank,
  reachForSiteCount,
  scoreRisk,
  type RiskAnswers,
  type RiskBand,
  type RiskInput,
  type RiskResult,
} from './risk';
import { dateKeyOf, formatDuration, HOUR, MINUTE } from './time';
import type { ApprovalRole, Change, ChangeType } from './types';

export const TYPE_LABEL: Record<ChangeType, string> = {
  standard: 'Standard',
  normal: 'Normal',
  emergency: 'Emergency',
};

export const TYPE_RULES: Record<ChangeType, { summary: string; approvals: string; review: string }> = {
  standard: {
    summary:
      'Low-risk, repeatable work from the catalogue. Pre-approved by the CAB, so it is logged and scheduled without a meeting, as long as it stays inside the template limits.',
    approvals: 'None at the time. The CAB approved the template; every use is logged.',
    review: 'Only if it fails.',
  },
  normal: {
    summary:
      'Anything that is not a standard or emergency change. Risk-scored, conflict-checked and approved by the Change Advisory Board before it is scheduled.',
    approvals:
      'Change manager and a technical reviewer always; each system owner; clinical operations for clinical systems; privacy and security for security controls or patient data; the COO for high risk.',
    review: 'If it fails, or if it was high risk.',
  },
  emergency: {
    summary:
      'Work that cannot wait for the next CAB because an incident is hurting patients, staff or security now. Approved by the Emergency CAB, which can meet by phone.',
    approvals:
      'Emergency CAB: change manager and each system owner, plus privacy and security for security controls or patient data. Approvals may be recorded after the fact.',
    review: 'Always, within 5 business days of the work finishing.',
  },
};

export const ROLE_LABEL: Record<ApprovalRole, string> = {
  change_manager: 'Change manager',
  technical_reviewer: 'Technical reviewer',
  system_owner: 'System owner',
  clinical_ops: 'Clinical operations',
  security_privacy: 'Privacy and security',
  executive: 'Executive sponsor',
};

export const CHANGE_MANAGER: PersonId = 'rokoye';
/** Steps in when the change manager or a system owner is also doing or asking for the work. */
export const DELEGATE: PersonId = 'gwhitcombe';
export const CLINICAL_OPS: PersonId = 'lbrooks';
export const SECURITY_OFFICER: PersonId = 'spark';
export const EXECUTIVE: PersonId = 'gwhitcombe';
export const MIN_DISTINCT_APPROVERS = 2;

export interface StandardTemplate {
  id: string;
  title: string;
  systems: SystemId[];
  description: string;
  maxMinutes: number;
  maxSites: number;
  ceiling: RiskBand;
  openingHoursAllowed: boolean;
  answers: RiskAnswers;
  backoutPlan: string;
  testEvidence: string;
}

const LOW: RiskAnswers = {
  downtime: 'none',
  complexity: 'routine',
  testing: 'full',
  backout: 'quick',
  history: 'done_ok',
  security: 'no',
  phi: 'no',
};

export const CATALOGUE: StandardTemplate[] = [
  {
    id: 'STD-01',
    title: 'Monthly OS and browser updates for clinic workstations',
    systems: ['mdm'],
    description: 'Release the tested monthly update ring to all managed Windows and macOS workstations.',
    maxMinutes: 4 * 60,
    maxSites: 10,
    ceiling: 'low',
    openingHoursAllowed: false,
    answers: { ...LOW, testing: 'pilot' },
    backoutPlan:
      'Pause the ring in MDM and roll the update back on affected devices with the uninstall policy.',
    testEvidence:
      'Pilot ring (IT and two front desk machines per site) ran the build for 5 days without issues.',
  },
  {
    id: 'STD-02',
    title: 'Add or change a DNS record (not mail records)',
    systems: ['dns'],
    description: 'Create, update or remove a single A, CNAME or TXT record that does not affect mail flow.',
    maxMinutes: 60,
    maxSites: 10,
    ceiling: 'low',
    openingHoursAllowed: true,
    answers: LOW,
    backoutPlan:
      'Restore the previous record value from the zone export taken before the change. TTL is 300 seconds.',
    testEvidence: 'Record checked with the resolver test page; zone exported before the change.',
  },
  {
    id: 'STD-03',
    title: 'Printer replacement or driver update at one site',
    systems: ['print'],
    description: 'Swap a printer like-for-like or update its driver package at a single site.',
    maxMinutes: 2 * 60,
    maxSites: 1,
    ceiling: 'low',
    openingHoursAllowed: false,
    answers: LOW,
    backoutPlan: 'Reconnect the old printer or reassign the previous driver package in MDM.',
    testEvidence: 'Driver package tested on the IT bench printer of the same model.',
  },
  {
    id: 'STD-04',
    title: 'VoIP handset firmware at one site',
    systems: ['voip'],
    description: 'Apply the approved handset firmware to the phones at a single site.',
    maxMinutes: 2 * 60,
    maxSites: 1,
    ceiling: 'low',
    openingHoursAllowed: false,
    answers: LOW,
    backoutPlan:
      'Push the previous firmware from the phone system admin console; handsets reboot in about 3 minutes.',
    testEvidence: 'Firmware running on the IT office phones for two weeks.',
  },
  {
    id: 'STD-05',
    title: 'Managed app version update',
    systems: ['mdm'],
    description: 'Publish a new version of an already approved app to its existing device group.',
    maxMinutes: 2 * 60,
    maxSites: 10,
    ceiling: 'low',
    openingHoursAllowed: false,
    answers: { ...LOW, testing: 'pilot' },
    backoutPlan: 'Re-assign the previous app version to the group.',
    testEvidence: 'Pilot group of IT devices ran the new version for 3 days.',
  },
  {
    id: 'STD-06',
    title: 'Backup job schedule or retention change',
    systems: ['backup'],
    description: 'Change the schedule or extend the retention of an existing backup job.',
    maxMinutes: 2 * 60,
    maxSites: 10,
    ceiling: 'low',
    openingHoursAllowed: true,
    answers: LOW,
    backoutPlan: 'Restore the previous job settings from the configuration export.',
    testEvidence: 'Job configuration exported; next run checked in the backup console.',
  },
  {
    id: 'STD-07',
    title: 'Add an approved address to an existing firewall allow-list',
    systems: ['fw'],
    description:
      'Add a vendor address, already approved by security, to an existing allow-list object on the Asheville data centre firewall.',
    maxMinutes: 60,
    maxSites: 1,
    ceiling: 'low',
    openingHoursAllowed: false,
    answers: { ...LOW, security: 'yes' },
    backoutPlan: 'Remove the address from the object and push the policy; previous config revision kept.',
    testEvidence: 'Address and port confirmed with the vendor; config revision saved before the change.',
  },
  {
    id: 'STD-08',
    title: 'Like-for-like Wi-Fi access point replacement',
    systems: ['wifi'],
    description:
      'Replace a failed access point with the same model and adopt it into the existing site profile.',
    maxMinutes: 90,
    maxSites: 1,
    ceiling: 'low',
    openingHoursAllowed: false,
    answers: LOW,
    backoutPlan:
      'Neighbouring access points cover the area; reinstall the old unit if the new one misbehaves.',
    testEvidence: 'Replacement unit pre-staged and adopted on the bench controller.',
  },
  {
    id: 'STD-09',
    title: 'Distribution list or shared mailbox change',
    systems: ['m365'],
    description: 'Create a distribution list or shared mailbox, or change its members.',
    maxMinutes: 60,
    maxSites: 10,
    ceiling: 'low',
    openingHoursAllowed: true,
    answers: LOW,
    backoutPlan: 'Revert membership from the before-change export.',
    testEvidence: 'Membership export taken; request approved by the department manager.',
  },
  {
    id: 'STD-10',
    title: 'Payroll earnings or deduction code',
    systems: ['payroll'],
    description: 'Add or end-date an earnings or deduction code requested by HR.',
    maxMinutes: 60,
    maxSites: 10,
    ceiling: 'low',
    openingHoursAllowed: true,
    answers: LOW,
    backoutPlan: 'End-date the new code; no pay run has used it yet.',
    testEvidence: 'Code set up and checked in the payroll sandbox company by HR.',
  },
];

export const templateById = (id: string | undefined) => CATALOGUE.find((t) => t.id === id);

/** Derive the facts the questionnaire does not ask, then score. */
export function riskOf(change: Pick<Change, 'answers' | 'sites' | 'systems' | 'window'>): RiskResult {
  const input: RiskInput = {
    ...change.answers,
    reach: reachForSiteCount(change.sites.length),
    userImpact: userImpactOf(change),
  };
  return scoreRisk(input);
}

export interface RequiredApproval {
  key: string;
  role: ApprovalRole;
  reason: string;
  candidates: PersonId[];
}

/** Who has to sign, and why. Standard changes need nobody: the CAB approved the template. */
export function requiredApprovals(
  change: Pick<Change, 'type' | 'systems' | 'requester' | 'implementer' | 'answers'>,
  band: RiskBand,
): RequiredApproval[] {
  if (change.type === 'standard') return [];
  const out: RequiredApproval[] = [];
  const doers = new Set<PersonId>([change.implementer, change.requester]);
  const cm = doers.has(CHANGE_MANAGER) ? DELEGATE : CHANGE_MANAGER;
  out.push({
    key: 'change_manager',
    role: 'change_manager',
    reason:
      cm === CHANGE_MANAGER
        ? 'Chairs the CAB and owns the change calendar.'
        : `${nameOf(CHANGE_MANAGER)} is requesting or doing this change, so ${nameOf(DELEGATE)} signs as delegate.`,
    candidates: [cm],
  });
  if (change.type === 'normal') {
    out.push({
      key: 'technical_reviewer',
      role: 'technical_reviewer',
      reason:
        'Peer review of the plan, test evidence and backout by someone in IT who is not doing the work.',
      candidates: IT_TEAM.filter((p) => p !== change.implementer),
    });
  }
  const owners = new Map<PersonId, SystemId[]>();
  for (const s of change.systems) {
    const owner = systemById(s).owner;
    owners.set(owner, [...(owners.get(owner) ?? []), s]);
  }
  for (const [owner, systems] of owners) {
    const names = systems.map((s) => systemById(s).name).join(', ');
    const signer = owner === change.implementer ? DELEGATE : owner;
    out.push({
      key: `system_owner:${owner}`,
      role: 'system_owner',
      reason:
        signer === owner
          ? `Owns ${names} and accepts the business impact.`
          : `${nameOf(owner)} owns ${names} but is doing the work, so ${nameOf(DELEGATE)} signs instead.`,
      candidates: [signer],
    });
  }
  const clinical = change.systems.some((s) => systemById(s).clinical) || change.answers.downtime !== 'none';
  if (clinical && change.type === 'normal') {
    out.push({
      key: 'clinical_ops',
      role: 'clinical_ops',
      reason: 'Touches a clinical system, so clinic operations confirms the timing and the downtime plan.',
      candidates: [CLINICAL_OPS],
    });
  }
  if (change.answers.security === 'yes' || change.answers.phi === 'yes') {
    out.push({
      key: 'security_privacy',
      role: 'security_privacy',
      reason:
        change.answers.security === 'yes'
          ? 'Changes a security control.'
          : 'Touches systems or data holding patient information.',
      candidates: [SECURITY_OFFICER],
    });
  }
  if (band === 'high' && change.type === 'normal') {
    out.push({
      key: 'executive',
      role: 'executive',
      reason: 'High risk, so the COO accepts the residual risk for the business.',
      candidates: [EXECUTIVE],
    });
  }
  // Separation of duties: nobody approves work they are doing.
  const final = out.map((r) => ({ ...r, candidates: r.candidates.filter((p) => p !== change.implementer) }));
  // When one person holds every role (the IT manager owns the firewall and chairs the CAB), a second
  // person from IT must review, so no change goes ahead on a single signature.
  const people = new Set(final.flatMap((r) => r.candidates));
  if (people.size < MIN_DISTINCT_APPROVERS && !final.some((r) => r.role === 'technical_reviewer')) {
    final.push({
      key: 'technical_reviewer',
      role: 'technical_reviewer',
      reason: `${[...people].map(nameOf).join(' and ') || 'One person'} holds every other role, so a second person in IT reviews.`,
      candidates: IT_TEAM.filter((p) => p !== change.implementer && !people.has(p)),
    });
  }
  return final;
}

export interface ApprovalState {
  required: RequiredApproval[];
  approved: string[];
  pending: RequiredApproval[];
  rejectedBy?: { by: PersonId; note?: string; at: number };
  distinctApprovers: number;
  complete: boolean;
}

export function approvalState(change: Change, band: RiskBand): ApprovalState {
  const required = requiredApprovals(change, band);
  const approved = new Set<string>();
  const approvers = new Set<PersonId>();
  let rejectedBy: ApprovalState['rejectedBy'];
  for (const a of change.approvals) {
    if (a.decision === 'rejected') rejectedBy = { by: a.by, note: a.note, at: a.at };
    else if (required.some((r) => r.key === a.key && r.candidates.includes(a.by))) {
      approved.add(a.key);
      approvers.add(a.by);
    }
  }
  const pending = required.filter((r) => !approved.has(r.key));
  return {
    required,
    approved: [...approved],
    pending,
    rejectedBy,
    distinctApprovers: approvers.size,
    complete:
      change.type === 'standard' ||
      (pending.length === 0 && approvers.size >= MIN_DISTINCT_APPROVERS && rejectedBy === undefined),
  };
}

/** Why this person cannot sign this approval right now, or undefined if they can. */
export function cannotApprove(change: Change, req: RequiredApproval, person: PersonId): string | undefined {
  if (change.status !== 'awaiting_approval') return 'The change is not waiting for approval.';
  if (person === change.implementer) return 'Nobody can approve a change they are implementing.';
  if (change.approvals.some((a) => a.key === req.key && a.decision === 'approved'))
    return 'Already approved.';
  if (!req.candidates.includes(person)) {
    const who = req.candidates.map(nameOf).join(' or ');
    return who ? `Only ${who} can sign as ${ROLE_LABEL[req.role].toLowerCase()}.` : 'Nobody eligible.';
  }
  return undefined;
}

/** Business days of notice the CAB needs for a normal change. */
export function requiredLeadDays(type: ChangeType, band: RiskBand): number {
  if (type !== 'normal') return 0;
  return band === 'high' ? 5 : 3;
}

export interface LeadTime {
  businessDays: number;
  required: number;
  late: boolean;
}

export function leadTimeOf(
  change: Pick<Change, 'type' | 'window' | 'submittedAt'>,
  band: RiskBand,
  now: number,
): LeadTime {
  const submitted = change.submittedAt ?? now;
  const businessDays = businessDaysBetween(dateKeyOf(submitted), dateKeyOf(change.window.start));
  const required = requiredLeadDays(change.type, band);
  return { businessDays, required, late: change.type === 'normal' && businessDays < required };
}

/** Why a change does not qualify as the standard change it claims to be. Empty when it does. */
export function standardIssues(
  change: Pick<Change, 'templateId' | 'systems' | 'sites' | 'window'>,
  risk: RiskResult,
): string[] {
  const t = templateById(change.templateId);
  if (!t) return ['Pick a template from the standard change catalogue.'];
  const issues: string[] = [];
  const outside = change.systems.filter((s) => !t.systems.includes(s));
  if (outside.length > 0)
    issues.push(
      `${t.id} covers ${t.systems.map((s) => systemById(s).name).join(', ')} only, not ${outside
        .map((s) => systemById(s).name)
        .join(', ')}.`,
    );
  if (bandRank(risk.band) > bandRank(t.ceiling))
    issues.push(
      `Risk works out ${BAND_LABEL[risk.band].toLowerCase()} (${risk.score} points); ${t.id} allows ${BAND_LABEL[t.ceiling].toLowerCase()} only.`,
    );
  const minutes = (change.window.end - change.window.start) / MINUTE;
  if (minutes > t.maxMinutes)
    issues.push(
      `The window is ${formatDuration(minutes * MINUTE)}; ${t.id} allows ${formatDuration(t.maxMinutes * MINUTE)}.`,
    );
  if (change.sites.length > t.maxSites)
    issues.push(
      `${t.id} covers ${t.maxSites === 1 ? 'one site' : `${t.maxSites} sites`} at a time, not ${change.sites.length}.`,
    );
  if (!t.openingHoursAllowed && openingHoursOverlap(change.window, change.sites).length > 0)
    issues.push(`${t.id} must be done outside opening hours.`);
  return issues;
}

export interface Assessment {
  risk: RiskResult;
  conflicts: Conflict[];
  blockers: Conflict[];
  warnings: Conflict[];
  approvals: ApprovalState;
  lead: LeadTime;
  standardIssues: string[];
}

export function assess(
  change: Change,
  all: readonly Change[],
  blackouts: readonly Blackout[],
  now: number,
): Assessment {
  const risk = riskOf(change);
  // A rejected or cancelled change no longer holds its window, so it has nothing to conflict with.
  const live = change.status !== 'rejected' && change.status !== 'cancelled';
  const conflicts = live ? detectConflicts(change, all, blackouts) : [];
  return {
    risk,
    conflicts,
    blockers: conflicts.filter((c) => c.severity === 'blocker'),
    warnings: conflicts.filter((c) => c.severity === 'warning'),
    approvals: approvalState(change, risk.band),
    lead: leadTimeOf(change, risk.band, now),
    standardIssues: change.type === 'standard' ? standardIssues(change, risk) : [],
  };
}

export type FieldErrors = Partial<
  Record<
    | 'title'
    | 'description'
    | 'systems'
    | 'sites'
    | 'window'
    | 'backoutPlan'
    | 'testEvidence'
    | 'incident'
    | 'justification'
    | 'templateId'
    | 'implementer',
    string
  >
>;

export const MAX_WINDOW_HOURS = 12;

/** What must be filled in before a change can be submitted. */
export function validateForSubmit(
  change: Pick<
    Change,
    | 'type'
    | 'title'
    | 'description'
    | 'systems'
    | 'sites'
    | 'window'
    | 'backoutPlan'
    | 'testEvidence'
    | 'incident'
    | 'justification'
    | 'templateId'
    | 'implementer'
    | 'requester'
  >,
  now: number,
): FieldErrors {
  const e: FieldErrors = {};
  if (change.title.trim().length < 8) e.title = 'Give the change a title of at least 8 characters.';
  if (change.description.trim().length < 20)
    e.description = 'Describe what will change and why, in at least 20 characters.';
  if (change.systems.length === 0) e.systems = 'Pick at least one system.';
  if (change.sites.length === 0) e.sites = 'Pick at least one site.';
  const { start, end } = change.window;
  if (!Number.isFinite(start) || !Number.isFinite(end)) e.window = 'Set a start and an end.';
  else if (end <= start) e.window = 'The window must end after it starts.';
  else if (end - start > MAX_WINDOW_HOURS * HOUR)
    e.window = `Windows longer than ${MAX_WINDOW_HOURS} hours should be split into separate changes.`;
  else if (change.type !== 'emergency' && start < now)
    e.window = 'The window has already started. Pick a future time.';
  if (change.backoutPlan.trim().length < 20)
    e.backoutPlan = 'A backout plan is required: how you will undo it and how long that takes.';
  if (change.type !== 'emergency' && change.testEvidence.trim().length < 10)
    e.testEvidence = 'Say how it was tested, or why it cannot be.';
  if (change.type === 'emergency') {
    if (!/^INC-\d{3,}$/.test((change.incident ?? '').trim()))
      e.incident = 'Emergency changes must name the incident, for example INC-2291.';
    if ((change.justification ?? '').trim().length < 20)
      e.justification = 'Say why this cannot wait for the next CAB.';
  }
  if (change.type === 'standard' && !templateById(change.templateId))
    e.templateId = 'Pick a catalogue template.';
  return e;
}

export const SITE_SETS: { label: string; sites: SiteId[] }[] = [
  { label: 'All sites', sites: ['AVL', 'CLT', 'DUR', 'GVL', 'KNX', 'ROA', 'CHA', 'SPA', 'BNE', 'REM'] },
  { label: 'All clinics', sites: ['AVL', 'CLT', 'DUR', 'GVL', 'KNX', 'ROA', 'CHA', 'SPA', 'BNE'] },
];
