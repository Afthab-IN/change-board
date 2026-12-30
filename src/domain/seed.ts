/**
 * Nine months of Cedarline's change history and the next few weeks of planned work, built from a fixed
 * seed. The notable changes (failures, rollbacks, emergencies after incidents, the conflicts waiting on
 * the board) are written out by hand; routine work around them is generated, placed only where it
 * passes the same conflict checks the app applies.
 */
import { addBusinessDays, blackoutsBetween, isBusinessDay, type Blackout } from './calendar';
import { detectConflicts } from './conflicts';
import { CLINICS, SITES, type PersonId, type SiteId, type SystemId } from './org';
import { requiredApprovals, riskOf, templateById } from './policy';
import { createRng, type Rng } from './prng';
import { DEFAULT_ANSWERS, type RiskAnswers } from './risk';
import { reviewRequirement } from './review';
import {
  addDays,
  dateKeyOf,
  daysInMonth,
  HOUR,
  makeDateKey,
  MINUTE,
  parseDateKey,
  weekdayOf,
  zonedToUtc,
  type DateKey,
} from './time';
import type { Approval, Change, ChangeStatus, ChangeType, LogEntry, Outcome } from './types';
import { ROLE_LABEL } from './policy';

/** The demo runs on a fixed clock so the board, the tests and the screenshots always agree. */
export const DEMO_NOW = zonedToUtc({ year: 2026, month: 12, day: 30, hour: 9, minute: 30 });
export const HISTORY_FROM = '2026-04';
export const HISTORY_TO = '2026-12';
export const SEED = 0x5ca1ab1e;

export function seedBlackouts(): Blackout[] {
  return blackoutsBetween('2026-03-01', '2027-04-30');
}

const ALL: SiteId[] = SITES.map((s) => s.id);
const CLIN: SiteId[] = CLINICS.map((s) => s.id);

const at = (date: DateKey, time: string) => {
  const [h, m] = time.split(':').map(Number) as [number, number];
  return zonedToUtc({ ...parseDateKey(date), hour: h, minute: m });
};

interface Spec {
  title: string;
  description: string;
  type: ChangeType;
  templateId?: string;
  systems: SystemId[];
  sites: SiteId[];
  requester: PersonId;
  implementer: PersonId;
  date: DateKey;
  time: string;
  minutes: number;
  answers?: Partial<RiskAnswers>;
  backout?: string;
  test?: string;
  incident?: string;
  justification?: string;
  /** Business days between submission and the window. Emergencies are submitted minutes before. */
  lead?: number;
  status?: ChangeStatus;
  /** For changes still waiting: how many of the required approvals are in. */
  approvalsGiven?: number;
  outcome?: {
    outcome: Outcome;
    rolledBack?: boolean;
    notes: string;
    /** Minutes after the window opened that work finished, if not at the planned end. */
    endedAfter?: number;
  };
  review?: { findings: string; actions: string; afterBusinessDays?: number };
  rejected?: { by: PersonId; key: string; note: string };
  cancelled?: string;
  retrospective?: boolean;
}

const FIREWALL_BACKOUT =
  'Restore the saved configuration revision and reboot onto the previous firmware partition. About 20 minutes per site.';

/* Hand-written history: the changes the CAB still talks about. */
const STORIES: Spec[] = [
  {
    title: 'Wi-Fi: move staff authentication to the new RADIUS servers',
    description:
      'Point the staff SSID at the new pair of RADIUS servers so the old Windows server can be retired. Certificates are issued by the new internal CA.',
    type: 'normal',
    systems: ['wifi'],
    sites: CLIN,
    requester: 'icastellanos',
    implementer: 'icastellanos',
    date: '2026-04-14',
    time: '19:00',
    minutes: 90,
    answers: {
      complexity: 'moderate',
      testing: 'pilot',
      backout: 'manual',
      history: 'first',
      security: 'yes',
    },
    backout:
      'Point the controller back at the old RADIUS pair (saved profile). Devices reconnect within 2 minutes.',
    test: 'Pilot with IT laptops at Asheville for a week, no failures.',
    lead: 6,
    outcome: {
      outcome: 'failed',
      rolledBack: true,
      notes:
        'Clinic iPads at Durham and Greenville would not join: they trust a pinned certificate chain from the MDM Wi-Fi profile and refused the new server certificate. Rolled back to the old RADIUS pair after 40 minutes.',
      endedAfter: 70,
    },
    review: {
      findings:
        'The new server certificate came from a different intermediate. iPads only trust the chain pinned in their MDM Wi-Fi profile. The pilot used laptops only, so nobody saw it.',
      actions:
        'Every Wi-Fi pilot includes one device of each model. Push the updated trust profile through MDM a week before the cut-over, then retry.',
      afterBusinessDays: 2,
    },
  },
  {
    title: 'Wi-Fi: RADIUS cut-over, second attempt with the iPad trust profile',
    description:
      'Retry of the April RADIUS move. The updated trust profile reached all iPads on 21 April; pilot widened to include one iPad per clinic.',
    type: 'normal',
    systems: ['wifi'],
    sites: CLIN,
    requester: 'icastellanos',
    implementer: 'icastellanos',
    date: '2026-04-28',
    time: '19:00',
    minutes: 90,
    answers: {
      complexity: 'moderate',
      testing: 'pilot',
      backout: 'manual',
      history: 'done_issues',
      security: 'yes',
    },
    backout:
      'Point the controller back at the old RADIUS pair (saved profile). Devices reconnect within 2 minutes.',
    test: 'Pilot with one iPad and one laptop at every clinic for 5 days.',
    lead: 5,
    outcome: { outcome: 'successful', notes: '' },
  },
  {
    title: 'Payroll: staff sign in with Microsoft 365 single sign-on',
    description:
      'Replace local payroll passwords with Microsoft 365 sign-in so leavers lose access the day they leave.',
    type: 'normal',
    systems: ['payroll', 'm365'],
    sites: ALL,
    requester: 'dferreira',
    implementer: 'tlindqvist',
    date: '2026-05-19',
    time: '20:00',
    minutes: 120,
    answers: {
      complexity: 'moderate',
      testing: 'pilot',
      backout: 'manual',
      history: 'first',
      security: 'yes',
    },
    backout: 'Turn single sign-on off in the payroll admin console; local passwords still work.',
    test: 'HR and IT (11 people) used single sign-on for two weeks.',
    lead: 4,
    outcome: {
      outcome: 'failed',
      rolledBack: true,
      notes:
        '38 staff whose payroll email differs from their Microsoft 365 address (mostly name changes) could not sign in. Switched payroll back to local passwords at 21:40.',
    },
    review: {
      findings:
        'Payroll matches users on email address. Nobody compared the two directories before the change; the pilot group all had matching addresses.',
      actions:
        'HR to correct the 38 payroll email addresses. Add a directory comparison report to the plan before retrying.',
      afterBusinessDays: 3,
    },
  },
  {
    title: 'Payroll: single sign-on, second attempt after the address clean-up',
    description:
      'Retry of the May change. Payroll email addresses now match Microsoft 365 for all 162 staff.',
    type: 'normal',
    systems: ['payroll', 'm365'],
    sites: ALL,
    requester: 'dferreira',
    implementer: 'tlindqvist',
    date: '2026-06-09',
    time: '20:00',
    minutes: 90,
    answers: {
      complexity: 'moderate',
      testing: 'pilot',
      backout: 'manual',
      history: 'done_issues',
      security: 'yes',
    },
    backout: 'Turn single sign-on off in the payroll admin console; local passwords still work.',
    test: 'Directory comparison shows 162 of 162 addresses matching. Pilot widened to 30 staff.',
    lead: 5,
    outcome: { outcome: 'successful', notes: '' },
  },
  {
    title: 'Interface engine upgrade 5.1 to 5.2',
    description:
      'Vendor upgrade of the HL7 interface engine for ChartWell, Pinecrest Labs and the clearinghouse. 5.1 leaves support in September.',
    type: 'normal',
    systems: ['iface'],
    sites: CLIN,
    requester: 'narinze',
    implementer: 'tlindqvist',
    date: '2026-06-13',
    time: '21:00',
    minutes: 240,
    answers: {
      downtime: 'lt60',
      complexity: 'complex',
      testing: 'full',
      backout: 'manual',
      history: 'first',
      phi: 'yes',
    },
    backout:
      'Revert the server to the pre-upgrade snapshot and replay queued messages from the inbound store.',
    test: 'Upgrade rehearsed in staging with the vendor test message set.',
    lead: 7,
    outcome: {
      outcome: 'failed',
      rolledBack: true,
      notes:
        'After the upgrade the ADT feed to Pinecrest Labs stopped acknowledging and 212 messages queued. Rolled back to the 5.1 snapshot after 50 minutes and replayed the queue. No messages lost.',
      endedAfter: 200,
    },
    review: {
      findings:
        'Staging used synthetic messages. Production ADT messages carry a custom ZPI segment that the stricter 5.2 parser rejects. Nobody had real traffic in staging.',
      actions:
        'Replay a de-identified day of production traffic in staging before any interface upgrade. Vendor ticket raised for the ZPI segment.',
      afterBusinessDays: 2,
    },
  },
  {
    title: 'Interface engine upgrade 5.2, second attempt with production traffic replay',
    description: 'Retry of the June upgrade with the vendor fix for the ZPI segment.',
    type: 'normal',
    systems: ['iface'],
    sites: CLIN,
    requester: 'narinze',
    implementer: 'tlindqvist',
    date: '2026-07-11',
    time: '21:00',
    minutes: 240,
    answers: {
      downtime: 'lt60',
      complexity: 'complex',
      testing: 'full',
      backout: 'manual',
      history: 'done_issues',
      phi: 'yes',
    },
    backout:
      'Revert the server to the pre-upgrade snapshot and replay queued messages from the inbound store.',
    test: 'A de-identified day of production traffic (41,880 messages) replayed in staging with zero rejects.',
    lead: 8,
    outcome: { outcome: 'successful', notes: '', endedAfter: 150 },
    review: {
      findings: 'Clean upgrade. The replay found two more segment differences, both fixed before the night.',
      actions: 'Keep the replay set and refresh it every quarter.',
      afterBusinessDays: 2,
    },
  },
  {
    title: 'Emergency: expand the interface engine message store after the disk filled',
    description: 'Grow the data disk and prune the message archive so the engine can accept messages again.',
    type: 'emergency',
    systems: ['iface'],
    sites: CLIN,
    requester: 'tlindqvist',
    implementer: 'tlindqvist',
    date: '2026-06-24',
    time: '14:10',
    minutes: 45,
    answers: {
      downtime: 'lt15',
      complexity: 'moderate',
      testing: 'none',
      backout: 'manual',
      history: 'first',
      phi: 'yes',
    },
    backout:
      'Disk growth cannot be undone but is harmless; the archive prune is a move to cold storage and can be restored.',
    test: 'Cannot be tested first: production is down.',
    incident: 'INC-2104',
    justification:
      'Lab results stopped arriving in ChartWell at 13:20 for every clinic. Clinicians were phoning Pinecrest for critical values.',
    retrospective: true,
    outcome: { outcome: 'successful', notes: 'Queue drained by 15:05; 1,904 results delivered.' },
    review: {
      findings:
        'The message archive was never pruned and filled the disk at 13:20. There was no disk space alert on this server.',
      actions: 'Disk space alert at 80 percent on every server. Archive pruning job keeps 90 days.',
      afterBusinessDays: 3,
    },
  },
  {
    title: 'Emergency: block brute-force sources on the VPN portal',
    description: 'Geo-block and rate-limit the SSL VPN portal and block the worst source ranges.',
    type: 'emergency',
    systems: ['fw'],
    sites: ALL,
    requester: 'icastellanos',
    implementer: 'icastellanos',
    date: '2026-07-02',
    time: '23:15',
    minutes: 25,
    answers: { complexity: 'routine', testing: 'none', backout: 'quick', history: 'first', security: 'yes' },
    backout: FIREWALL_BACKOUT,
    test: 'Cannot be tested first: attack in progress.',
    incident: 'INC-2131',
    justification:
      'Over 9,000 failed VPN sign-ins in an hour from rotating addresses; three Charlotte accounts locked out.',
    outcome: {
      outcome: 'successful',
      notes: 'Failed sign-ins dropped to background level within ten minutes.',
    },
    review: {
      findings: 'The VPN portal accepted sign-ins from any country and had no rate limit.',
      actions:
        'Keep the geo-block. Move remote access to the mesh VPN with device certificates (planned for Q1).',
      afterBusinessDays: 4,
    },
  },
  {
    title: 'Firewall firmware 7.2 to 7.4, all sites',
    description: 'Upgrade all ten firewalls to 7.4 for the SD-WAN fixes the vendor shipped in May.',
    type: 'normal',
    systems: ['fw'],
    sites: ALL,
    requester: 'rokoye',
    implementer: 'icastellanos',
    date: '2026-07-18',
    time: '22:00',
    minutes: 180,
    answers: {
      downtime: 'lt15',
      complexity: 'complex',
      testing: 'pilot',
      backout: 'manual',
      history: 'first',
      security: 'yes',
    },
    backout: FIREWALL_BACKOUT,
    test: 'Lab firewall ran 7.4 for three weeks; Asheville upgraded the week before as a pilot.',
    lead: 6,
    outcome: {
      outcome: 'failed',
      rolledBack: true,
      notes:
        'Site-to-site tunnels to Roanoke and Boone did not come back after the reboot: 7.4 changed the default IKE proposal and those two sites use older ISP routers in front. Rolled both back to 7.2 after 70 minutes; the other eight sites stayed on 7.4.',
      endedAfter: 230,
    },
    review: {
      findings:
        'The pilot site (Asheville) uses a direct fibre link, so the IKE default change never showed. Roanoke and Boone are the only sites behind ISP routers.',
      actions:
        'Set IKE proposals explicitly on every tunnel. Pick pilot sites that cover each network design, not the easiest one.',
      afterBusinessDays: 3,
    },
  },
  {
    title: 'Emergency: firewall firmware 7.4.3 for an actively exploited SSL VPN flaw',
    description:
      'Apply the vendor hotfix to all ten firewalls. Roanoke and Boone tunnels get explicit IKE proposals first.',
    type: 'emergency',
    systems: ['fw'],
    sites: ALL,
    requester: 'rokoye',
    implementer: 'icastellanos',
    date: '2026-08-06',
    time: '21:00',
    minutes: 90,
    answers: {
      downtime: 'lt15',
      complexity: 'complex',
      testing: 'pilot',
      backout: 'manual',
      history: 'done_issues',
      security: 'yes',
    },
    backout: FIREWALL_BACKOUT,
    test: 'Hotfix applied to the lab firewall at 17:00; tunnels re-tested with explicit IKE proposals.',
    incident: 'INC-2147',
    justification:
      'Vendor advisory for an SSL VPN flaw being exploited in the wild. Our portal logged matching probe requests at 15:40.',
    outcome: {
      outcome: 'successful',
      notes: 'All ten sites on 7.4.3 by 22:20. Roanoke and Boone tunnels stable.',
      endedAfter: 80,
    },
    review: {
      findings:
        'No sign of compromise in the VPN logs before the patch. The July lessons (explicit IKE proposals) made this a clean night.',
      actions:
        'Subscribe the IT shared mailbox to the vendor PSIRT feed. Compromise assessment closed under INC-2147.',
      afterBusinessDays: 2,
    },
  },
  {
    title: 'MDM: compliance policy requires iPadOS 18 on clinic iPads',
    description:
      'Mark clinic iPads non-compliant if they are below iPadOS 18, which closes several lock screen bypasses.',
    type: 'normal',
    systems: ['mdm'],
    sites: CLIN,
    requester: 'spark',
    implementer: 'tlindqvist',
    date: '2026-09-10',
    time: '19:00',
    minutes: 60,
    answers: {
      complexity: 'routine',
      testing: 'pilot',
      backout: 'quick',
      history: 'first',
      security: 'yes',
      phi: 'yes',
    },
    backout: 'Unassign the compliance policy; devices re-evaluate within 15 minutes.',
    test: 'Policy assigned to the IT iPads for a week.',
    lead: 4,
    outcome: {
      outcome: 'failed',
      rolledBack: true,
      notes:
        '31 clinic iPads had not updated and were marked non-compliant when the policy evaluated at 07:00. Non-compliant devices lose their Wi-Fi certificate, so intake iPads at four clinics went offline. Policy unassigned at 07:40; certificates reissued by 08:15.',
      endedAfter: 795,
    },
    review: {
      findings:
        'The policy was right but had no grace period. OS versions were checked the day the change was approved, not the morning it took effect, and 31 iPads had deferred the update.',
      actions:
        'Compliance policies get a 7-day grace period and a report of devices that would fail, reviewed the day before.',
      afterBusinessDays: 2,
    },
  },
  {
    title: 'VoIP: holiday and after-hours call routing for all clinics',
    description:
      'One call flow for after-hours and holidays: callers hear the clinic message, then go to the nurse line.',
    type: 'normal',
    systems: ['voip'],
    sites: CLIN,
    requester: 'lbrooks',
    implementer: 'icastellanos',
    date: '2026-10-08',
    time: '18:30',
    minutes: 60,
    answers: { complexity: 'moderate', testing: 'pilot', backout: 'quick', history: 'first' },
    backout: 'Re-select the previous call flows per clinic (kept as copies).',
    test: 'Test calls to Asheville and Boone after hours on the staging number.',
    lead: 5,
    outcome: {
      outcome: 'failed',
      rolledBack: false,
      notes:
        'After-hours calls to Spartanburg went to an unmonitored voicemail box overnight instead of the nurse line: its clinic schedule still pointed at the old flow. Found at 07:45 from a patient complaint; routing fixed forward at 08:05.',
      endedAfter: 815,
    },
    review: {
      findings:
        'Spartanburg had a local schedule override from 2025 that took priority over the new flow. Test calls covered two clinics of nine.',
      actions: 'Test call to every clinic after any call routing change. Remove local schedule overrides.',
      afterBusinessDays: 3,
    },
  },
  {
    title: 'Wi-Fi: turn off 2.4 GHz on the staff network at all clinics',
    description:
      'Staff devices all support 5 GHz. Turning 2.4 GHz off reduces interference and roaming problems.',
    type: 'normal',
    systems: ['wifi'],
    sites: CLIN,
    requester: 'icastellanos',
    implementer: 'icastellanos',
    date: '2026-10-21',
    time: '19:00',
    minutes: 60,
    answers: { complexity: 'routine', testing: 'pilot', backout: 'quick', history: 'first' },
    backout: 'Re-enable the 2.4 GHz radio profile.',
    test: 'Asheville ran 5 GHz only for a week.',
    lead: 5,
    rejected: {
      by: 'lbrooks',
      key: 'clinical_ops',
      note: 'The infusion pump telemetry at Chattanooga only supports 2.4 GHz. Exclude Chattanooga or wait for the pump replacement in spring.',
    },
  },
  {
    title: 'Emergency: rotate the backup service account password found in a shared script',
    description: 'Rotate the password, update the backup jobs, and remove the script from the shared drive.',
    type: 'emergency',
    systems: ['backup', 'm365'],
    sites: ALL,
    requester: 'spark',
    implementer: 'tlindqvist',
    date: '2026-10-14',
    time: '16:00',
    minutes: 90,
    answers: {
      complexity: 'moderate',
      testing: 'none',
      backout: 'manual',
      history: 'first',
      security: 'yes',
      phi: 'yes',
    },
    backout: 'The old password is not restored. If jobs fail, re-enter the new password in each job.',
    test: 'Cannot be tested first. Backup jobs run manually afterwards.',
    incident: 'INC-2203',
    justification:
      'The backup service account password was in a script on a shared drive readable by 40 staff. That account can read every mailbox.',
    outcome: {
      outcome: 'issues',
      notes: 'Two jobs failed overnight on a cached credential; re-run at 07:30 and completed.',
    },
    review: {
      findings:
        'The script was written in 2024 for a one-off restore and never removed. Review was late because of the Q4 security test week.',
      actions: 'Move the account to a managed identity. Secret scanning on the shared drives every week.',
      afterBusinessDays: 7,
    },
  },
  {
    title: 'DNS: move the DMARC policy from none to reject',
    description: 'Tell receiving mail servers to reject mail that fails DMARC for cedarlinehealth.example.',
    type: 'normal',
    systems: ['dns', 'm365'],
    sites: ALL,
    requester: 'spark',
    implementer: 'icastellanos',
    date: '2026-11-04',
    time: '19:00',
    minutes: 15,
    answers: { complexity: 'routine', testing: 'pilot', backout: 'quick', history: 'first', security: 'yes' },
    backout: 'Set the DMARC record back to p=none. TTL is 300 seconds.',
    test: '30 days of DMARC aggregate reports reviewed.',
    lead: 4,
    outcome: {
      outcome: 'failed',
      rolledBack: true,
      notes:
        'Pay stub notifications sent by the payroll provider on our behalf were rejected the next morning: the provider was missing from SPF and does not sign with our domain. Policy set back to none at 10:20.',
      endedAfter: 920,
    },
    review: {
      findings:
        'The aggregate reports did show the payroll provider failing, but only on pay weeks, and the 30 days reviewed held one pay run that was misread as spoofing.',
      actions: 'Add the payroll provider to SPF. Step through quarantine at 25 percent before reject.',
      afterBusinessDays: 2,
    },
  },
  {
    title: 'DNS: remove the retired patient portal records',
    description: 'Delete the A and CNAME records for the old patient portal host.',
    type: 'standard',
    templateId: 'STD-02',
    systems: ['dns'],
    sites: ALL,
    requester: 'icastellanos',
    implementer: 'icastellanos',
    date: '2026-11-08',
    time: '18:00',
    minutes: 30,
    lead: 2,
    outcome: {
      outcome: 'failed',
      rolledBack: false,
      notes:
        'The record set selected for deletion included the MX record. Inbound mail bounced overnight. Restored under emergency change.',
    },
    review: {
      findings:
        'The DNS console bulk-select picked every record on the host, including MX. The template says "not mail records" but nothing stopped it.',
      actions: 'Export the zone before every DNS change (now in STD-02). Mail records get a delete lock.',
      afterBusinessDays: 1,
    },
  },
  {
    title: 'Emergency: restore the MX record deleted in error',
    description: 'Recreate the MX record from the zone export and check inbound mail flow.',
    type: 'emergency',
    systems: ['dns'],
    sites: ALL,
    requester: 'icastellanos',
    implementer: 'icastellanos',
    date: '2026-11-09',
    time: '07:10',
    minutes: 25,
    answers: { complexity: 'routine', testing: 'none', backout: 'quick', history: 'first' },
    backout: 'Delete the record again (not a realistic need).',
    test: 'Cannot be tested first. Inbound test mail from an outside account afterwards.',
    incident: 'INC-2236',
    justification:
      'No inbound mail at any site since Sunday evening, including lab and referral notices sent by mail.',
    retrospective: true,
    outcome: {
      outcome: 'successful',
      notes: 'Inbound mail flowing at 07:28. 1,312 deferred messages delivered by 09:00.',
    },
    review: {
      findings:
        'Root cause was the Sunday DNS change. Sending servers retried, so most mail arrived late rather than lost.',
      actions: 'See the review of the Sunday DNS change. Add an external mail flow check every 15 minutes.',
      afterBusinessDays: 4,
    },
  },
  {
    title: 'DNS: add the payroll provider to SPF',
    description: 'Include the payroll provider in the SPF record so pay stub notices pass SPF.',
    type: 'normal',
    systems: ['dns', 'm365'],
    sites: ALL,
    requester: 'spark',
    implementer: 'icastellanos',
    date: '2026-11-18',
    time: '19:00',
    minutes: 15,
    answers: {
      complexity: 'routine',
      testing: 'full',
      backout: 'quick',
      history: 'done_ok',
      security: 'yes',
    },
    backout: 'Restore the previous SPF record from the zone export.',
    test: 'SPF record checked with an SPF validator; 9 DNS lookups, under the limit of 10.',
    lead: 4,
    outcome: { outcome: 'successful', notes: '' },
  },
  {
    title: 'Label printer driver update at Greenville',
    description: 'Move the Greenville lab label printers to the new driver package.',
    type: 'standard',
    templateId: 'STD-03',
    systems: ['print'],
    sites: ['GVL'],
    requester: 'lbrooks',
    implementer: 'tlindqvist',
    date: '2026-12-17',
    time: '19:00',
    minutes: 60,
    lead: 3,
    outcome: {
      outcome: 'failed',
      rolledBack: true,
      notes:
        'The new driver printed specimen labels with the barcode cut off. Old driver package re-assigned at 19:50 and a sample label run checked.',
      endedAfter: 55,
    },
    review: {
      findings: 'The bench printer is the same model but loaded with wider label stock than Greenville uses.',
      actions:
        'Keep a roll of every label size on the bench. Lab manager signs off a test label before drivers go to a clinic.',
      afterBusinessDays: 2,
    },
  },
  {
    title: 'Emergency: block a phishing sender and remove malicious inbox rules',
    description:
      'Block the sending domain, purge the message from all mailboxes, remove the forwarding rules and reset the two accounts.',
    type: 'emergency',
    systems: ['m365'],
    sites: ALL,
    requester: 'spark',
    implementer: 'tlindqvist',
    date: '2026-12-22',
    time: '11:20',
    minutes: 80,
    answers: {
      complexity: 'moderate',
      testing: 'none',
      backout: 'quick',
      history: 'done_ok',
      security: 'yes',
      phi: 'yes',
    },
    backout: 'Unblock the domain and release purged messages from the recoverable items folder.',
    test: 'Cannot be tested first: purge preview run against the 23 recipients.',
    incident: 'INC-2291',
    justification:
      'A credential phishing email reached 23 staff; two mailboxes were forwarding patient correspondence to an outside address.',
    outcome: {
      outcome: 'successful',
      notes:
        'Rules removed, sessions revoked and passwords reset by 12:40. Privacy officer assessing the forwarded mail.',
    },
  },
  {
    title: 'Firewall: SD-WAN policy steering EHR traffic to the primary link at Roanoke and Boone',
    description: 'Prefer the fibre link for ChartWell traffic and use the backup link only on failure.',
    type: 'normal',
    systems: ['fw'],
    sites: ['ROA', 'BNE'],
    requester: 'icastellanos',
    implementer: 'icastellanos',
    date: '2026-05-06',
    time: '19:30',
    minutes: 60,
    answers: {
      complexity: 'moderate',
      testing: 'pilot',
      backout: 'quick',
      history: 'first',
      security: 'yes',
    },
    backout: FIREWALL_BACKOUT,
    test: 'Policy tested on the lab firewall with simulated link loss.',
    lead: 4,
    outcome: {
      outcome: 'issues',
      notes:
        'Boone failover took 90 seconds instead of 10 on the first test; health check interval shortened on the night.',
    },
  },
  {
    title: 'Clearinghouse: send claim batches at 22:00 instead of 18:00',
    description: 'Later batch so same-day charges entered by the evening clinic are included.',
    type: 'normal',
    systems: ['billing', 'iface'],
    sites: ['REM'],
    requester: 'mademi',
    implementer: 'tlindqvist',
    date: '2026-09-16',
    time: '19:00',
    minutes: 30,
    answers: { complexity: 'routine', testing: 'full', backout: 'quick', history: 'done_ok', phi: 'yes' },
    backout: 'Set the batch schedule back to 18:00.',
    test: 'Northgate confirmed the 22:00 slot; test batch sent to their test endpoint.',
    lead: 6,
    outcome: { outcome: 'successful', notes: '' },
  },
  {
    title: 'Print server migration to the new virtual host',
    description: 'Move all print queues to the new print server.',
    type: 'normal',
    systems: ['print'],
    sites: CLIN,
    requester: 'tlindqvist',
    implementer: 'tlindqvist',
    date: '2026-11-19',
    time: '19:00',
    minutes: 120,
    answers: { complexity: 'moderate', testing: 'pilot', backout: 'manual', history: 'first' },
    backout: 'Re-point the MDM printer policy at the old server.',
    test: 'Queues for Asheville moved and used for a week.',
    lead: 5,
    cancelled: 'Replaced by cloud printing in the 2027 plan; no point moving the server first.',
  },
  ...(['2026-05-16', '2026-08-15', '2026-11-14'] as DateKey[]).map((date, i): Spec => ({
    title: `ChartWell EHR quarterly update 24.${i + 1}`,
    description: 'Vendor quarterly release: fixes, new order sets and the updated drug interaction database.',
    type: 'normal',
    systems: ['ehr'],
    sites: CLIN,
    requester: 'narinze',
    implementer: 'tlindqvist',
    date,
    time: '21:00',
    minutes: 300,
    answers: {
      downtime: 'gt60',
      complexity: 'complex',
      testing: 'full',
      backout: 'hard',
      history: 'done_ok',
      phi: 'yes',
    },
    backout:
      'The vendor can restore the pre-update database snapshot within 4 hours. Downtime procedures stay in force until the go/no-go call.',
    test: 'Release tested in the ChartWell test tenant by clinical informatics and two super users per clinic.',
    lead: 9,
    outcome:
      i === 1
        ? {
            outcome: 'issues',
            notes: 'Order set import ran 70 minutes over; clinics opened on time. Vendor root cause pending.',
            endedAfter: 370,
          }
        : { outcome: 'successful', notes: '', endedAfter: 260 },
    review: {
      findings:
        i === 1
          ? 'Import time grew with the size of our order set library. The vendor runbook estimate was based on a smaller customer.'
          : 'Clean update. Downtime 2 hours 10 minutes against 3 hours planned.',
      actions:
        i === 1
          ? 'Ask the vendor for an import time estimate based on our data before each update.'
          : 'None.',
      afterBusinessDays: i === 2 ? 6 : 3,
    },
  })),
];

/* The weeks ahead: what the board shows on 30 December. */
const UPCOMING: Spec[] = [
  {
    title: 'Backup: keep Microsoft 365 mailbox backups for seven years',
    description: 'Extend mailbox backup retention from 3 to 7 years to match the records retention schedule.',
    type: 'standard',
    templateId: 'STD-06',
    systems: ['backup'],
    sites: ALL,
    requester: 'tlindqvist',
    implementer: 'tlindqvist',
    date: '2026-12-30',
    time: '09:00',
    minutes: 90,
    lead: 1,
    status: 'in_progress',
  },
  {
    title: 'Firewall: replace the remote access VPN certificate before it expires',
    description:
      'The VPN portal certificate expires on 8 January. Install the renewed certificate on all ten firewalls.',
    type: 'normal',
    systems: ['fw'],
    sites: ALL,
    requester: 'icastellanos',
    implementer: 'icastellanos',
    date: '2026-12-31',
    time: '20:00',
    minutes: 90,
    answers: {
      complexity: 'moderate',
      testing: 'pilot',
      backout: 'quick',
      history: 'done_ok',
      security: 'yes',
    },
    backout: 'Re-select the old certificate on each firewall; it stays valid until 8 January.',
    test: 'New certificate installed on the lab firewall and tested with the VPN client.',
    lead: 3,
    status: 'awaiting_approval',
    approvalsGiven: 2,
  },
  {
    title: 'ChartWell EHR quarterly update 25.1',
    description:
      'Vendor quarterly release with the 2027 code set updates and the new e-prescribing workflow.',
    type: 'normal',
    systems: ['ehr'],
    sites: CLIN,
    requester: 'narinze',
    implementer: 'tlindqvist',
    date: '2027-01-16',
    time: '21:00',
    minutes: 360,
    answers: {
      downtime: 'gt60',
      complexity: 'complex',
      testing: 'full',
      backout: 'hard',
      history: 'done_ok',
      phi: 'yes',
    },
    backout:
      'The vendor can restore the pre-update database snapshot within 4 hours. Downtime procedures stay in force until the go/no-go call.',
    test: 'Release in the ChartWell test tenant since 14 December; clinical informatics sign-off on 22 December.',
    lead: 11,
    status: 'awaiting_approval',
    approvalsGiven: 3,
  },
  {
    title: 'Interface engine: renew the TLS certificate on the Pinecrest Labs feed',
    description:
      'Install the renewed certificate on the HL7 over TLS connection to Pinecrest Labs. Current certificate expires on 24 January.',
    type: 'normal',
    systems: ['iface'],
    sites: CLIN,
    requester: 'narinze',
    implementer: 'icastellanos',
    date: '2027-01-16',
    time: '22:00',
    minutes: 60,
    answers: {
      downtime: 'lt15',
      complexity: 'routine',
      testing: 'full',
      backout: 'quick',
      history: 'done_ok',
      security: 'yes',
      phi: 'yes',
    },
    backout: 'Re-select the old certificate; it stays valid until 24 January.',
    test: 'Pinecrest confirmed the new chain against their test endpoint.',
    lead: 7,
    status: 'scheduled',
  },
  {
    title: 'Wi-Fi controller upgrade to 10.2, all clinics',
    description:
      'Controller and access point firmware upgrade for the roaming fixes. Access points reboot in rolling groups.',
    type: 'normal',
    systems: ['wifi'],
    sites: CLIN,
    requester: 'icastellanos',
    implementer: 'icastellanos',
    date: '2027-01-09',
    time: '09:00',
    minutes: 120,
    answers: { complexity: 'moderate', testing: 'pilot', backout: 'manual', history: 'done_ok' },
    backout:
      'Downgrade the controller from the saved image; access points follow automatically. About 40 minutes.',
    test: 'Lab controller and the IT office access points on 10.2 for two weeks.',
    lead: 7,
    status: 'awaiting_approval',
    approvalsGiven: 0,
  },
  {
    title: 'Microsoft 365: block legacy authentication for all staff',
    description:
      'Conditional access policy that blocks IMAP, POP and basic SMTP sign-in. Two scanners move to app passwords first.',
    type: 'normal',
    systems: ['m365'],
    sites: ALL,
    requester: 'rokoye',
    implementer: 'tlindqvist',
    date: '2027-01-12',
    time: '19:00',
    minutes: 120,
    answers: {
      complexity: 'moderate',
      testing: 'pilot',
      backout: 'quick',
      history: 'first',
      security: 'yes',
      phi: 'yes',
    },
    backout: 'Switch the conditional access policy to report-only.',
    test: 'Report-only for 30 days: two scanners and one service account found and fixed.',
    lead: 8,
    status: 'scheduled',
  },
  {
    title: 'Microsoft 365: rename front desk shared mailboxes to the new scheme',
    description: 'Rename 18 front desk shared mailboxes and update the auto-replies to the new clinic names.',
    type: 'normal',
    systems: ['m365'],
    sites: CLIN,
    requester: 'lbrooks',
    implementer: 'icastellanos',
    date: '2027-01-12',
    time: '20:00',
    minutes: 120,
    answers: { complexity: 'routine', testing: 'full', backout: 'quick', history: 'done_ok' },
    backout: 'Rename back from the export taken before the change.',
    test: 'Rename script run against two test mailboxes.',
    lead: 6,
    status: 'awaiting_approval',
    approvalsGiven: 1,
  },
  {
    title: 'Payroll: load the 2027 tax tables and add the per-diem nurse pay group',
    description:
      'Tax table update from the provider and a new pay group for per-diem nurses starting in February.',
    type: 'normal',
    systems: ['payroll'],
    sites: ALL,
    requester: 'dferreira',
    implementer: 'tlindqvist',
    date: '2027-01-14',
    time: '18:00',
    minutes: 60,
    answers: { complexity: 'moderate', testing: 'full', backout: 'manual', history: 'done_ok' },
    backout: 'Remove the pay group; tax tables revert by restoring the payroll configuration export.',
    test: 'Both set up in the payroll sandbox company and a test pay run checked by HR.',
    lead: 6,
    status: 'awaiting_approval',
    approvalsGiven: 0,
  },
  {
    title: 'VoIP: new after-hours call flow for Boone',
    description: 'Boone joins the shared after-hours flow, with a message about the new walk-in hours.',
    type: 'normal',
    systems: ['voip'],
    sites: ['BNE'],
    requester: 'lbrooks',
    implementer: 'icastellanos',
    date: '2027-01-06',
    time: '19:30',
    minutes: 60,
    answers: { complexity: 'routine', testing: 'full', backout: 'quick', history: 'done_ok' },
    backout: 'Re-select the current Boone call flow (kept as a copy).',
    test: 'Staging number tested after hours; test call to every clinic planned after the change.',
    lead: 5,
    status: 'scheduled',
  },
  {
    title: 'MDM: six-digit passcode on clinic iPads',
    description: 'Raise the iPad passcode requirement from four to six digits, with a 7-day grace period.',
    type: 'normal',
    systems: ['mdm'],
    sites: CLIN,
    requester: 'spark',
    implementer: 'tlindqvist',
    date: '2027-01-07',
    time: '19:00',
    minutes: 60,
    answers: {
      complexity: 'routine',
      testing: 'pilot',
      backout: 'quick',
      history: 'done_issues',
      security: 'yes',
      phi: 'yes',
    },
    backout: 'Unassign the passcode policy; devices keep their current passcode.',
    test: 'IT iPads on the policy for a week; report of devices that would be affected reviewed.',
    lead: 6,
    status: 'scheduled',
  },
  {
    title: 'Replace the Charlotte front desk printer',
    description: 'Like-for-like replacement of the failing front desk printer at Charlotte.',
    type: 'standard',
    templateId: 'STD-03',
    systems: ['print'],
    sites: ['CLT'],
    requester: 'lbrooks',
    implementer: 'icastellanos',
    date: '2027-01-11',
    time: '18:30',
    minutes: 60,
    lead: 2,
    status: 'scheduled',
  },
  {
    title: "Firewall: allow Pinecrest Labs' new results server to the interface engine",
    description: 'Add 198.51.100.44 to the Pinecrest allow-list object, as confirmed by their change notice.',
    type: 'standard',
    templateId: 'STD-07',
    systems: ['fw'],
    sites: ['AVL'],
    requester: 'narinze',
    implementer: 'icastellanos',
    date: '2027-01-05',
    time: '19:00',
    minutes: 30,
    lead: 2,
    status: 'scheduled',
  },
  {
    title: 'Backup appliance firmware 8.2',
    description: 'Firmware update for the backup appliance and the offsite replication target.',
    type: 'normal',
    systems: ['backup'],
    sites: ALL,
    requester: 'tlindqvist',
    implementer: 'tlindqvist',
    date: '2027-01-10',
    time: '08:00',
    minutes: 180,
    answers: { complexity: 'moderate', testing: 'pilot', backout: 'manual', history: 'done_ok' },
    backout: 'Boot the previous firmware partition; jobs resume from the last checkpoint.',
    test: 'Replication target updated first on 3 January as the pilot.',
    lead: 5,
    status: 'scheduled',
  },
  {
    title: "Clearinghouse: move claim submission to Northgate's new endpoint",
    description:
      'Northgate retires the old SFTP endpoint on 15 February. Move 837 claim and 835 remittance traffic to their API.',
    type: 'normal',
    systems: ['billing', 'iface'],
    sites: ['REM'],
    requester: 'mademi',
    implementer: 'tlindqvist',
    date: '2027-01-25',
    time: '19:00',
    minutes: 240,
    answers: {
      downtime: 'none',
      complexity: 'complex',
      testing: 'pilot',
      backout: 'manual',
      history: 'first',
      security: 'yes',
      phi: 'yes',
    },
    backout: 'Re-enable the SFTP channel in the interface engine; Northgate keeps it open until 15 February.',
    test: 'Draft: test batches to the Northgate test API planned for the week of 11 January.',
    status: 'draft',
  },
  {
    title: 'DNS: DMARC policy to quarantine at 25 percent',
    description:
      'First step towards reject, as agreed in the November review: quarantine a quarter of failing mail.',
    type: 'normal',
    systems: ['dns', 'm365'],
    sites: ALL,
    requester: 'spark',
    implementer: 'icastellanos',
    date: '2027-01-20',
    time: '19:00',
    minutes: 15,
    answers: {
      complexity: 'routine',
      testing: 'pilot',
      backout: 'quick',
      history: 'done_issues',
      security: 'yes',
    },
    backout: 'Set the DMARC record back to p=none. TTL is 300 seconds.',
    test: 'Six weeks of aggregate reports since the SPF fix show every legitimate sender passing.',
    lead: 9,
    status: 'awaiting_approval',
    approvalsGiven: 2,
  },
  {
    title: 'Wi-Fi: captive portal for the Knoxville guest network',
    description: 'Add a terms page to the guest network at Knoxville, the pilot for all clinics.',
    type: 'normal',
    systems: ['wifi'],
    sites: ['KNX'],
    requester: 'lbrooks',
    implementer: 'icastellanos',
    date: '2027-01-18',
    time: '19:00',
    minutes: 60,
    answers: { complexity: 'routine', testing: 'full', backout: 'quick', history: 'first' },
    backout: 'Turn the portal off on the guest SSID.',
    test: 'Portal tested on the IT office guest SSID.',
    lead: 9,
    status: 'awaiting_approval',
    approvalsGiven: 0,
  },
  {
    title: 'January OS and browser updates, clinic workstations',
    description: 'Release the January update ring to all managed workstations.',
    type: 'standard',
    templateId: 'STD-01',
    systems: ['mdm'],
    sites: ALL,
    requester: 'tlindqvist',
    implementer: 'tlindqvist',
    date: '2027-01-14',
    time: '19:00',
    minutes: 180,
    lead: 3,
    status: 'scheduled',
  },
];

/* Routine work generated around the stories. */
interface Archetype {
  weight: number;
  make: (
    rng: Rng,
    month: number,
  ) => Omit<Spec, 'date' | 'time' | 'lead'> & { slots: string[]; days: number[] };
}

const pickSite = (rng: Rng): SiteId => rng.pick(CLIN);
const siteName = (id: SiteId) => SITES.find((s) => s.id === id)?.name ?? id;
const EVENINGS = ['18:30', '19:00', '19:30', '20:00'];
const WEEKNIGHTS = [1, 2, 3, 4];

function standard(
  templateId: string,
  title: string,
  sites: SiteId[],
  implementer: PersonId,
  requester: PersonId,
  minutes: number,
) {
  const t = templateById(templateId);
  if (!t) throw new Error(templateId);
  return {
    title,
    description: t.description,
    type: 'standard' as const,
    templateId,
    systems: t.systems,
    sites,
    requester,
    implementer,
    minutes,
    slots: EVENINGS,
    days: WEEKNIGHTS,
  };
}

const ARCHETYPES: Archetype[] = [
  {
    weight: 7,
    make: (rng) => {
      const s = pickSite(rng);
      return standard(
        'STD-03',
        rng.pick([
          `Replace the front desk printer at ${siteName(s)}`,
          `Label printer driver update at ${siteName(s)}`,
          `Prescription printer tray lock at ${siteName(s)}`,
        ]),
        [s],
        'tlindqvist',
        'lbrooks',
        60,
      );
    },
  },
  {
    weight: 5,
    make: (rng) => {
      const s = pickSite(rng);
      return standard(
        'STD-04',
        `Handset firmware 4.${rng.int(2, 9)} at ${siteName(s)}`,
        [s],
        'icastellanos',
        'icastellanos',
        60,
      );
    },
  },
  {
    weight: 6,
    make: (rng) =>
      standard(
        'STD-05',
        `${rng.pick(['ChartWell Mobile', 'Microsoft Teams', 'Authenticator', 'Pinecrest Orders', 'VPN client', 'Password manager'])} ${rng.int(3, 9)}.${rng.int(0, 12)} to clinic devices`,
        CLIN,
        'tlindqvist',
        'tlindqvist',
        60,
      ),
  },
  {
    weight: 4,
    make: (rng) =>
      standard(
        'STD-02',
        rng.pick([
          'DNS: CNAME for the new benefits portal',
          'DNS: TXT verification record for the e-fax service',
          'DNS: update the patient survey host record',
          'DNS: remove the old intranet alias',
          'DNS: record for the new badge printer service',
        ]),
        ALL,
        'icastellanos',
        'icastellanos',
        30,
      ),
  },
  {
    weight: 3,
    make: (rng) =>
      standard(
        'STD-06',
        rng.pick([
          'Backup: add the new HR share to nightly jobs',
          'Backup: move the file server job to 01:00',
          'Backup: weekly restore test job for the finance share',
        ]),
        ALL,
        'tlindqvist',
        'tlindqvist',
        60,
      ),
  },
  {
    weight: 4,
    make: (rng) =>
      standard(
        'STD-07',
        `Firewall: allow ${rng.pick(['Pinecrest Labs', 'Northgate Billing Services', 'the e-fax provider', 'the dictation vendor', 'the payroll provider'])} support address`,
        ['AVL'],
        'icastellanos',
        'icastellanos',
        30,
      ),
  },
  {
    weight: 4,
    make: (rng) => {
      const s = pickSite(rng);
      return standard(
        'STD-08',
        `Replace access point ${s}-AP${rng.int(1, 14)} at ${siteName(s)}`,
        [s],
        'icastellanos',
        'icastellanos',
        60,
      );
    },
  },
  {
    weight: 5,
    make: (rng) =>
      standard(
        'STD-09',
        rng.pick([
          'Shared mailbox for referrals coordination',
          'Distribution list for the infection control group',
          'Shared mailbox for prior authorisations',
          'Membership change for the clinic managers list',
          'Distribution list for flu clinic volunteers',
        ]),
        ALL,
        'tlindqvist',
        'lbrooks',
        30,
      ),
  },
  {
    weight: 3,
    make: (rng) =>
      standard(
        'STD-10',
        `Payroll: ${rng.pick(['shift differential', 'call pay', 'tuition reimbursement', 'uniform allowance', 'HSA employer match'])} code`,
        ALL,
        'tlindqvist',
        'dferreira',
        30,
      ),
  },
  {
    weight: 4,
    make: (rng) => ({
      title: `Interface engine: ${rng.pick(['new result route for Pinecrest microbiology', 'map the new visit types to billing', 'add the radiology order feed for Durham', 'retire the old immunisation registry route'])}`,
      description:
        'Interface engine route or mapping change, tested in staging with replayed production traffic.',
      type: 'normal',
      systems: ['iface'],
      sites: CLIN,
      requester: 'narinze',
      implementer: 'tlindqvist',
      minutes: 60,
      answers: {
        downtime: 'lt15',
        complexity: 'moderate',
        testing: 'full',
        backout: 'quick',
        history: rng.pick(['done_ok', 'first'] as const),
        phi: 'yes',
      },
      backout: 'Disable the route and re-enable the previous version from the engine configuration history.',
      test: 'Replayed a de-identified day of production traffic in staging.',
      slots: ['19:00', '20:00', '21:00'],
      days: WEEKNIGHTS,
    }),
  },
  {
    weight: 3,
    make: (rng) => ({
      title: `Firewall: ${rng.pick(['quarterly rule review, remove unused rules', 'tighten outbound rules for the clinic guest network', 'log forwarding to the new log collector', 'update the geo-block list'])}`,
      description: 'Firewall policy change across all sites, reviewed by a second engineer before the night.',
      type: 'normal',
      systems: ['fw'],
      sites: ALL,
      requester: 'rokoye',
      implementer: 'icastellanos',
      minutes: 90,
      answers: {
        complexity: 'moderate',
        testing: 'pilot',
        backout: 'quick',
        history: 'done_ok',
        security: 'yes',
      },
      backout: FIREWALL_BACKOUT,
      test: 'Rule hit counts reviewed for 90 days; change applied to the lab firewall first.',
      slots: ['20:00', '21:00'],
      days: [2, 3, 4],
    }),
  },
  {
    weight: 4,
    make: (rng) => ({
      title: `Microsoft 365: ${rng.pick(['conditional access for the remote revenue cycle team', 'external sharing limited to approved domains', 'mailbox audit retention to one year', 'sensitivity label for referrals', 'block auto-forwarding to outside addresses'])}`,
      description: 'Microsoft 365 policy change, run in report-only or with a pilot group first.',
      type: 'normal',
      systems: ['m365'],
      sites: ALL,
      requester: rng.pick(['spark', 'rokoye'] as const),
      implementer: 'tlindqvist',
      minutes: 60,
      answers: {
        complexity: 'moderate',
        testing: 'pilot',
        backout: 'quick',
        history: rng.pick(['done_ok', 'first'] as const),
        security: 'yes',
        phi: 'yes',
      },
      backout: 'Set the policy to report-only or unassign it; takes effect within 15 minutes.',
      test: 'Report-only for two weeks, or a pilot group of IT and HR.',
      slots: ['19:00', '20:00'],
      days: WEEKNIGHTS,
    }),
  },
  {
    weight: 3,
    make: (rng) => ({
      title: `MDM: ${rng.pick(['FileVault escrow check for Mac laptops', 'kiosk profile for check-in iPads', 'USB storage block on Windows workstations', 'new Wi-Fi certificate template', 'screen lock after 5 minutes on shared PCs'])}`,
      description:
        'Device configuration change rolled out by group, with a report of devices that would be affected reviewed the day before.',
      type: 'normal',
      systems: ['mdm'],
      sites: CLIN,
      requester: rng.pick(['spark', 'tlindqvist'] as const),
      implementer: 'tlindqvist',
      minutes: 60,
      answers: {
        complexity: 'routine',
        testing: 'pilot',
        backout: 'quick',
        history: 'done_ok',
        security: 'yes',
      },
      backout: 'Unassign the profile; devices revert at next check-in.',
      test: 'Assigned to IT devices for a week.',
      slots: ['19:00', '20:00'],
      days: WEEKNIGHTS,
    }),
  },
  {
    weight: 3,
    make: (rng) => {
      const s = pickSite(rng);
      return {
        title: `VoIP: ${rng.pick(['new hunt group for the front desk', 'nurse line overflow', 'hold message update', 'add the new provider extensions'])} at ${siteName(s)}`,
        description: 'Call flow change at one site.',
        type: 'normal',
        systems: ['voip'],
        sites: [s],
        requester: 'lbrooks',
        implementer: 'icastellanos',
        minutes: 60,
        answers: { complexity: 'routine', testing: 'full', backout: 'quick', history: 'done_ok' },
        backout: 'Re-select the previous call flow (kept as a copy).',
        test: 'Staging number tested; test calls after the change.',
        slots: ['18:30', '19:00'],
        days: WEEKNIGHTS,
      };
    },
  },
  {
    weight: 2,
    make: (rng) => ({
      title: `Wi-Fi: ${rng.pick(['controller patch release', 'band steering on the staff network', 'guest network bandwidth limit', 'new VLAN for medical devices'])}`,
      description: 'Wireless change across all clinics, applied to the lab controller first.',
      type: 'normal',
      systems: ['wifi'],
      sites: CLIN,
      requester: 'icastellanos',
      implementer: 'icastellanos',
      minutes: 90,
      answers: { complexity: 'moderate', testing: 'pilot', backout: 'manual', history: 'done_ok' },
      backout: 'Restore the controller configuration backup taken before the change.',
      test: 'Lab controller and the IT office access points for a week.',
      slots: ['20:00', '21:00'],
      days: [2, 3, 4],
    }),
  },
  {
    weight: 2,
    make: (rng) => ({
      title: `Backup: ${rng.pick(['appliance patch release', 'immutable copy retention to 30 days', 'new offsite replication schedule'])}`,
      description: 'Backup platform change. Jobs paused during the window.',
      type: 'normal',
      systems: ['backup'],
      sites: ALL,
      requester: 'tlindqvist',
      implementer: 'tlindqvist',
      minutes: 120,
      answers: { complexity: 'moderate', testing: 'pilot', backout: 'manual', history: 'done_ok' },
      backout: 'Boot the previous firmware partition or restore the saved job configuration.',
      test: 'Replication target updated first.',
      slots: ['08:00'],
      days: [0],
    }),
  },
  {
    weight: 2,
    make: (rng) => ({
      title: `Clearinghouse: ${rng.pick(['new payer IDs for the state plans', 'eligibility check batch to 05:00', 'remittance file archive to 7 years'])}`,
      description: 'Billing clearinghouse configuration change, tested with Northgate.',
      type: 'normal',
      systems: ['billing'],
      sites: ['REM'],
      requester: 'mademi',
      implementer: 'tlindqvist',
      minutes: 60,
      answers: { complexity: 'routine', testing: 'full', backout: 'quick', history: 'done_ok', phi: 'yes' },
      backout: 'Restore the previous clearinghouse settings from the export.',
      test: 'Test batch accepted by the Northgate test endpoint.',
      slots: ['18:30', '19:00'],
      days: WEEKNIGHTS,
    }),
  },
];

const ISSUE_NOTES = [
  'Took 40 minutes longer than planned; no user impact.',
  'One device needed a manual reboot; fixed on the night.',
  'Two users at one clinic called the next morning; resolved by the service desk.',
  'Vendor support call needed to finish; completed inside the window.',
];

/** Monthly totals of routine work, before the stories are added. */
const ROUTINE_PER_MONTH: Record<number, number> = {
  4: 10,
  5: 10,
  6: 9,
  7: 10,
  8: 11,
  9: 10,
  10: 10,
  11: 9,
  12: 8,
};

function submittedAt(rng: Rng, start: number, type: ChangeType, leadBusinessDays: number): number {
  if (type === 'emergency') return start - rng.int(10, 35) * MINUTE;
  const startDay = dateKeyOf(start);
  let day = addBusinessDays(startDay, -Math.max(leadBusinessDays, 0));
  if (leadBusinessDays === 0) day = startDay;
  const hour = rng.int(9, 15);
  const t = at(day, `${hour}:${rng.pick(['05', '20', '35', '50'])}`);
  return Math.min(t, start - 2 * HOUR);
}

function buildApprovals(rng: Rng, c: Change, given: number | 'all', retrospective: boolean): Approval[] {
  const band = riskOf(c).band;
  const required = requiredApprovals(c, band);
  const count = given === 'all' ? required.length : Math.min(given, required.length);
  const submitted = c.submittedAt ?? c.createdAt;
  const horizon = Math.min(c.window.start, DEMO_NOW - 30 * MINUTE);
  const span = c.type === 'emergency' ? 10 * MINUTE : Math.min(horizon - submitted, 4 * 24 * HOUR) * 0.8;
  const used = new Set<PersonId>();
  return required.slice(0, count).map((r, i) => {
    // Prefer someone who has not signed yet, so every change has at least two different approvers.
    const by = (r.candidates.find((p) => !used.has(p)) ?? r.candidates[0]) as PersonId;
    used.add(by);
    const at =
      c.type === 'emergency' && retrospective && i > 0
        ? (c.implementation?.end ?? c.window.end) + rng.int(30, 300) * MINUTE
        : submitted + ((i + 1) * span) / (count + 1) + rng.int(0, 40) * MINUTE;
    return {
      key: r.key,
      role: r.role,
      by,
      at: Math.round(at / MINUTE) * MINUTE,
      decision: 'approved',
      retrospective: c.type === 'emergency' && retrospective && i > 0 ? true : undefined,
    };
  });
}

let tempId = 0;

function build(rng: Rng, s: Spec): Change {
  const start = at(s.date, s.time);
  const window = { start, end: start + s.minutes * MINUTE };
  const t = s.templateId ? templateById(s.templateId) : undefined;
  const answers: RiskAnswers = { ...DEFAULT_ANSWERS, ...(t?.answers ?? {}), ...(s.answers ?? {}) };
  let submitted = s.status === 'draft' ? undefined : submittedAt(rng, start, s.type, s.lead ?? 3);
  // Nothing in the record can happen after the demo clock: pull late submissions back before it.
  if (submitted !== undefined && submitted > DEMO_NOW - 3 * HOUR)
    submitted = DEMO_NOW - rng.int(5, 30) * HOUR;
  const createdAt = (submitted ?? DEMO_NOW - 2 * 24 * HOUR) - rng.int(30, 600) * MINUTE;
  const c: Change = {
    id: `TMP-${++tempId}`,
    title: s.title,
    description: s.description,
    type: s.type,
    templateId: s.templateId,
    systems: s.systems,
    sites: s.sites,
    requester: s.requester,
    implementer: s.implementer,
    window,
    answers,
    backoutPlan: s.backout ?? t?.backoutPlan ?? '',
    testEvidence: s.test ?? t?.testEvidence ?? '',
    incident: s.incident,
    justification: s.justification,
    status: 'draft',
    createdAt,
    submittedAt: submitted,
    approvals: [],
    log: [],
  };

  const past = window.end <= DEMO_NOW;
  let status: ChangeStatus =
    s.status ?? (s.rejected ? 'rejected' : s.cancelled ? 'cancelled' : past ? 'completed' : 'scheduled');
  if (status === 'completed' || s.outcome) {
    const o = s.outcome ?? { outcome: 'successful' as const, notes: '' };
    const actualStart = start + rng.int(0, 8) * MINUTE;
    const end =
      o.endedAfter !== undefined
        ? start + o.endedAfter * MINUTE
        : window.end - rng.int(0, Math.min(30, s.minutes / 3)) * MINUTE;
    c.implementation = {
      start: actualStart,
      end: Math.max(end, actualStart + 5 * MINUTE),
      outcome: o.outcome,
      rolledBack: o.rolledBack ?? false,
      notes: o.notes,
      by: s.implementer,
    };
    status = 'completed';
  }
  c.status = status;
  const given = s.rejected
    ? 'all'
    : status === 'awaiting_approval'
      ? (s.approvalsGiven ?? 0)
      : status === 'draft'
        ? 0
        : 'all';
  c.approvals = buildApprovals(rng, c, given, s.retrospective ?? false);
  if (s.rejected) {
    const r = s.rejected;
    c.approvals = c.approvals.filter((a) => a.key !== r.key);
    c.approvals.push({
      key: r.key,
      role: 'clinical_ops',
      by: r.by,
      at: (c.submittedAt ?? createdAt) + 26 * HOUR,
      decision: 'rejected',
      note: r.note,
    });
  }
  if (s.review && c.implementation) {
    const band = riskOf(c).band;
    if (reviewRequirement(c, band).required || s.type === 'standard') {
      const days = s.review.afterBusinessDays ?? 3;
      let day = addBusinessDays(dateKeyOf(c.implementation.end), days);
      while (!isBusinessDay(day)) day = addDays(day, 1);
      const reviewAt = at(day, `${rng.int(10, 15)}:30`);
      c.review = { at: reviewAt, by: 'rokoye', findings: s.review.findings, actions: s.review.actions };
    }
  }
  c.log = buildLog(c, s);
  return c;
}

function buildLog(c: Change, s: Spec): LogEntry[] {
  const log: LogEntry[] = [{ at: c.createdAt, by: c.requester, text: 'Raised as a draft.' }];
  if (c.submittedAt !== undefined) {
    const band = riskOf(c).band;
    log.push({
      at: c.submittedAt,
      by: c.requester,
      text:
        c.type === 'standard'
          ? `Submitted. Pre-approved under ${c.templateId} and scheduled.`
          : `Submitted as a ${c.type} change, risk ${band}. ${c.type === 'emergency' ? `Sent to the Emergency CAB for ${c.incident}.` : 'Sent to the CAB.'}`,
    });
  }
  for (const a of c.approvals) {
    log.push({
      at: a.at,
      by: a.by,
      text:
        a.decision === 'approved'
          ? `Approved as ${ROLE_LABEL[a.role].toLowerCase()}.${a.retrospective ? ' Given by phone, recorded afterwards.' : ''}`
          : `Rejected as ${ROLE_LABEL[a.role].toLowerCase()}: "${a.note ?? ''}"`,
    });
  }
  if (c.type !== 'standard' && ['scheduled', 'in_progress', 'completed'].includes(c.status)) {
    const last = Math.max(
      ...c.approvals.filter((a) => !a.retrospective).map((a) => a.at),
      c.submittedAt ?? 0,
    );
    log.push({ at: last + MINUTE, by: 'rokoye', text: 'All approvals in and no blockers. Scheduled.' });
  }
  if (c.status === 'cancelled' && s.cancelled) {
    log.push({
      at: c.window.start - 3 * 24 * HOUR,
      by: 'rokoye',
      text: `Cancelled by Renata Okoye: "${s.cancelled}"`,
    });
  }
  if (c.status === 'in_progress')
    log.push({ at: c.window.start + 2 * MINUTE, by: c.implementer, text: 'Work started.' });
  if (c.implementation) {
    const i = c.implementation;
    log.push({ at: i.start, by: c.implementer, text: 'Work started.' });
    const text =
      i.outcome === 'failed'
        ? i.rolledBack
          ? 'Failed and rolled back.'
          : 'Failed, fixed forward.'
        : i.outcome === 'issues'
          ? 'Completed with issues.'
          : 'Completed successfully.';
    log.push({ at: i.end, by: c.implementer, text });
  }
  if (c.review) log.push({ at: c.review.at, by: c.review.by, text: 'Post-implementation review recorded.' });
  return log.sort((a, b) => a.at - b.at);
}

function routine(rng: Rng, placed: Change[], blackouts: Blackout[]): Change[] {
  const out: Change[] = [];
  const total = ARCHETYPES.reduce((s, a) => s + a.weight, 0);
  for (const [monthStr, count] of Object.entries(ROUTINE_PER_MONTH)) {
    const month = Number(monthStr);
    // The monthly workstation update ring, on the Thursday after the second Tuesday.
    const firstDay = makeDateKey(2026, month, 1);
    const secondTuesday = addDays(firstDay, ((2 - weekdayOf(firstDay) + 7) % 7) + 7);
    const ringDay = addDays(secondTuesday, 2);
    const monthName = new Date(Date.UTC(2026, month - 1, 1)).toLocaleString('en-US', {
      month: 'long',
      timeZone: 'UTC',
    });
    // If the Thursday is taken, the ring moves to the Wednesday, then the Tuesday.
    for (const shift of [0, -1, -2, 5]) {
      const ring: Spec = {
        ...standard(
          'STD-01',
          `${monthName} OS and browser updates, clinic workstations`,
          ALL,
          'tlindqvist',
          'tlindqvist',
          180,
        ),
        date: addDays(ringDay, shift),
        time: '19:00',
        lead: 3,
      };
      const ringChange = build(rng, ring);
      if (detectConflicts(ringChange, [...placed, ...out], blackouts).length === 0) {
        out.push(ringChange);
        break;
      }
    }

    for (let n = 0; n < count; n++) {
      const roll = rng.next() * total;
      let acc = 0;
      const arch = ARCHETYPES.find((a) => (acc += a.weight) > roll) ?? (ARCHETYPES[0] as Archetype);
      const base = arch.make(rng, month);
      for (let attempt = 0; attempt < 40; attempt++) {
        const day = makeDateKey(2026, month, rng.int(1, daysInMonth(2026, month)));
        if (!base.days.includes(weekdayOf(day))) continue;
        // Lead times get longer through the year as the CAB settles in.
        const lead =
          base.type === 'standard' ? rng.int(0, 3) : rng.int(month <= 6 ? 1 : 3, month <= 6 ? 8 : 12);
        const spec: Spec = { ...base, date: day, time: rng.pick(base.slots), lead };
        const start = at(day, spec.time);
        if (start + spec.minutes * MINUTE > DEMO_NOW - 12 * HOUR) continue;
        if (base.type === 'normal' && rng.chance(0.06)) {
          spec.outcome = { outcome: 'issues', notes: rng.pick(ISSUE_NOTES) };
        } else if (base.type === 'standard' && rng.chance(0.02)) {
          spec.outcome = { outcome: 'issues', notes: rng.pick(ISSUE_NOTES) };
        }
        const c = build(rng, spec);
        if (detectConflicts(c, [...placed, ...out], blackouts).length > 0) continue;
        if (c.type === 'standard' && riskOf(c).band !== 'low') continue;
        out.push(c);
        break;
      }
    }
  }
  return out;
}

export function seedChanges(): Change[] {
  tempId = 0;
  const rng = createRng(SEED);
  const blackouts = seedBlackouts();
  const stories = [...STORIES, ...UPCOMING].map((s) => build(rng, s));
  const all = [...stories, ...routine(rng, stories, blackouts)];
  // Ticket numbers follow the order the changes were raised.
  all.sort((a, b) => a.createdAt - b.createdAt || a.window.start - b.window.start);
  return all.map((c, i) => ({ ...c, id: `CHG-${1001 + i}` }));
}
