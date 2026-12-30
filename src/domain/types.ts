import type { PersonId, SiteId, SystemId } from './org';
import type { RiskAnswers } from './risk';
import type { Interval } from './time';

export type ChangeType = 'standard' | 'normal' | 'emergency';

export type ChangeStatus =
  'draft' | 'awaiting_approval' | 'scheduled' | 'in_progress' | 'completed' | 'rejected' | 'cancelled';

export type Outcome = 'successful' | 'issues' | 'failed';

export type ApprovalRole =
  | 'change_manager'
  | 'technical_reviewer'
  | 'system_owner'
  | 'clinical_ops'
  | 'security_privacy'
  | 'executive';

export interface Approval {
  /** Which required approval this answers, e.g. `change_manager` or `system_owner:narinze`. */
  key: string;
  role: ApprovalRole;
  by: PersonId;
  at: number;
  decision: 'approved' | 'rejected';
  note?: string;
  /** Emergency approval given by phone and written up afterwards. */
  retrospective?: boolean;
}

export interface Implementation {
  start: number;
  end: number;
  outcome: Outcome;
  rolledBack: boolean;
  notes: string;
  by: PersonId;
}

export interface Review {
  at: number;
  by: PersonId;
  findings: string;
  actions: string;
}

export interface LogEntry {
  at: number;
  by: PersonId;
  text: string;
}

export interface Change {
  id: string;
  title: string;
  description: string;
  type: ChangeType;
  /** Standard changes come from the catalogue. */
  templateId?: string;
  systems: SystemId[];
  sites: SiteId[];
  requester: PersonId;
  implementer: PersonId;
  window: Interval;
  answers: RiskAnswers;
  backoutPlan: string;
  testEvidence: string;
  /** Emergency changes name the incident that forced them. */
  incident?: string;
  justification?: string;
  status: ChangeStatus;
  createdAt: number;
  submittedAt?: number;
  approvals: Approval[];
  implementation?: Implementation;
  review?: Review;
  log: LogEntry[];
}
