/** Cedarline Health (fictional): sites, people, systems, who owns what, and how the systems depend on each other. */
import { HQ_TZ } from './time';

export type SiteId = 'AVL' | 'CLT' | 'DUR' | 'GVL' | 'KNX' | 'ROA' | 'CHA' | 'SPA' | 'BNE' | 'REM';

export interface OpeningHours {
  /** 0 is Sunday. */
  weekday: number;
  /** Minutes after local midnight. */
  open: number;
  close: number;
}

export interface Site {
  id: SiteId;
  name: string;
  state: string;
  tz: string;
  kind: 'clinic' | 'remote';
  hours: OpeningHours[];
}

const hm = (h: number, m = 0) => h * 60 + m;
const weekdays = (open: number, close: number): OpeningHours[] =>
  [1, 2, 3, 4, 5].map((weekday) => ({ weekday, open, close }));
const CLINIC_WEEK = weekdays(hm(7, 30), hm(18));
const SATURDAY: OpeningHours = { weekday: 6, open: hm(8), close: hm(12) };

export const SITES: readonly Site[] = [
  { id: 'AVL', name: 'Asheville', state: 'NC', tz: HQ_TZ, kind: 'clinic', hours: [...CLINIC_WEEK, SATURDAY] },
  { id: 'CLT', name: 'Charlotte', state: 'NC', tz: HQ_TZ, kind: 'clinic', hours: [...CLINIC_WEEK, SATURDAY] },
  { id: 'DUR', name: 'Durham', state: 'NC', tz: HQ_TZ, kind: 'clinic', hours: CLINIC_WEEK },
  { id: 'GVL', name: 'Greenville', state: 'SC', tz: HQ_TZ, kind: 'clinic', hours: CLINIC_WEEK },
  { id: 'KNX', name: 'Knoxville', state: 'TN', tz: HQ_TZ, kind: 'clinic', hours: [...CLINIC_WEEK, SATURDAY] },
  { id: 'ROA', name: 'Roanoke', state: 'VA', tz: HQ_TZ, kind: 'clinic', hours: CLINIC_WEEK },
  { id: 'CHA', name: 'Chattanooga', state: 'TN', tz: HQ_TZ, kind: 'clinic', hours: CLINIC_WEEK },
  { id: 'SPA', name: 'Spartanburg', state: 'SC', tz: HQ_TZ, kind: 'clinic', hours: CLINIC_WEEK },
  { id: 'BNE', name: 'Boone', state: 'NC', tz: HQ_TZ, kind: 'clinic', hours: CLINIC_WEEK },
  {
    id: 'REM',
    name: 'Remote revenue cycle',
    state: '',
    tz: HQ_TZ,
    kind: 'remote',
    hours: weekdays(hm(8), hm(17)),
  },
];

export const CLINICS = SITES.filter((s) => s.kind === 'clinic');
export const siteById = (id: SiteId): Site => {
  const s = SITES.find((x) => x.id === id);
  if (!s) throw new Error(`Unknown site ${id}`);
  return s;
};

export type PersonId =
  | 'rokoye'
  | 'tlindqvist'
  | 'icastellanos'
  | 'narinze'
  | 'mademi'
  | 'lbrooks'
  | 'spark'
  | 'gwhitcombe'
  | 'dferreira';

export interface Person {
  id: PersonId;
  name: string;
  title: string;
  it: boolean;
}

export const PEOPLE: readonly Person[] = [
  { id: 'rokoye', name: 'Renata Okoye', title: 'IT Manager, chairs the CAB', it: true },
  { id: 'tlindqvist', name: 'Tobias Lindqvist', title: 'Systems Administrator', it: true },
  { id: 'icastellanos', name: 'Imani Castellanos', title: 'Network and Support Engineer', it: true },
  { id: 'narinze', name: 'Nkechi Arinze', title: 'Clinical Informatics Lead', it: false },
  { id: 'mademi', name: 'Marcus Adeyemi', title: 'Revenue Cycle Director', it: false },
  { id: 'lbrooks', name: 'Leilani Brooks', title: 'Director of Clinic Operations', it: false },
  { id: 'spark', name: 'Sun-hee Park', title: 'Privacy and Security Officer', it: false },
  { id: 'gwhitcombe', name: 'Graham Whitcombe', title: 'Chief Operating Officer', it: false },
  { id: 'dferreira', name: 'Daniela Ferreira', title: 'HR and Payroll Manager', it: false },
];

export const personById = (id: PersonId): Person => {
  const p = PEOPLE.find((x) => x.id === id);
  if (!p) throw new Error(`Unknown person ${id}`);
  return p;
};
export const nameOf = (id: PersonId | undefined) => (id ? (PEOPLE.find((p) => p.id === id)?.name ?? id) : '');
export const IT_TEAM = PEOPLE.filter((p) => p.it).map((p) => p.id);

export type SystemId =
  | 'ehr'
  | 'iface'
  | 'billing'
  | 'fw'
  | 'dns'
  | 'wifi'
  | 'm365'
  | 'mdm'
  | 'voip'
  | 'backup'
  | 'payroll'
  | 'print';

export interface System {
  id: SystemId;
  name: string;
  /** Short name for the departure board. */
  short: string;
  owner: PersonId;
  /** Staff notice when it is down, so clinic hours matter. */
  userFacing: boolean;
  /** Patient care depends on it, so the clinical operations representative sits on the CAB. */
  clinical: boolean;
  /** Systems this one needs in order to work. */
  dependsOn: SystemId[];
  description: string;
}

export const SYSTEMS: readonly System[] = [
  {
    id: 'ehr',
    name: 'ChartWell EHR',
    short: 'EHR',
    owner: 'narinze',
    userFacing: true,
    clinical: true,
    dependsOn: ['fw', 'dns'],
    description: 'Hosted electronic health record used in every clinic.',
  },
  {
    id: 'iface',
    name: 'EHR interface engine',
    short: 'Interface',
    owner: 'narinze',
    userFacing: false,
    clinical: true,
    dependsOn: ['ehr', 'fw'],
    description: 'HL7 feeds between ChartWell, Pinecrest Labs and the billing clearinghouse.',
  },
  {
    id: 'billing',
    name: 'Billing clearinghouse link',
    short: 'Billing',
    owner: 'mademi',
    userFacing: true,
    clinical: false,
    dependsOn: ['iface', 'fw'],
    description: 'Claims and remittances with Northgate Billing Services.',
  },
  {
    id: 'fw',
    name: 'Firewalls and SD-WAN',
    short: 'Firewall',
    owner: 'rokoye',
    userFacing: true,
    clinical: false,
    dependsOn: [],
    description: 'Perimeter firewalls, site-to-site tunnels and remote access VPN for all sites.',
  },
  {
    id: 'dns',
    name: 'Domain and DNS',
    short: 'DNS',
    owner: 'rokoye',
    userFacing: false,
    clinical: false,
    dependsOn: [],
    description: 'cedarlinehealth.example zone, mail records and internal resolvers.',
  },
  {
    id: 'wifi',
    name: 'Clinic Wi-Fi',
    short: 'Wi-Fi',
    owner: 'rokoye',
    userFacing: true,
    clinical: true,
    dependsOn: ['fw', 'mdm'],
    description: 'Staff and guest wireless. Staff devices join with certificates issued through MDM.',
  },
  {
    id: 'm365',
    name: 'Microsoft 365 mail and identity',
    short: 'M365',
    owner: 'rokoye',
    userFacing: true,
    clinical: false,
    dependsOn: ['dns'],
    description: 'Mail, Teams, sign-in and conditional access for all staff.',
  },
  {
    id: 'mdm',
    name: 'MDM policies',
    short: 'MDM',
    owner: 'rokoye',
    userFacing: false,
    clinical: false,
    dependsOn: ['m365'],
    description: 'Device enrolment, compliance and configuration for laptops, iPads and phones.',
  },
  {
    id: 'voip',
    name: 'VoIP phone system',
    short: 'Phones',
    owner: 'lbrooks',
    userFacing: true,
    clinical: true,
    dependsOn: ['fw', 'dns'],
    description: 'Desk phones, call flows, after-hours routing and the nurse line.',
  },
  {
    id: 'backup',
    name: 'Backup and recovery',
    short: 'Backup',
    owner: 'rokoye',
    userFacing: false,
    clinical: false,
    dependsOn: ['m365', 'fw'],
    description: 'Mailbox and file backups with an offsite immutable copy.',
  },
  {
    id: 'payroll',
    name: 'Payroll and HR system',
    short: 'Payroll',
    owner: 'dferreira',
    userFacing: false,
    clinical: false,
    dependsOn: ['m365'],
    description: 'Hosted payroll, timesheets and benefits. Staff sign in with Microsoft 365.',
  },
  {
    id: 'print',
    name: 'Printers and label printers',
    short: 'Printers',
    owner: 'lbrooks',
    userFacing: true,
    clinical: true,
    dependsOn: ['wifi', 'mdm'],
    description: 'Front desk, lab label and prescription printers, drivers pushed through MDM.',
  },
];

export const SYSTEM_IDS = SYSTEMS.map((s) => s.id);

export const systemById = (id: SystemId): System => {
  const s = SYSTEMS.find((x) => x.id === id);
  if (!s) throw new Error(`Unknown system ${id}`);
  return s;
};

/**
 * The chain of "depends on" links from one system to another, or undefined if `from` does not rely on
 * `to` at all. `dependencyPath('billing', 'ehr')` is `['billing', 'iface', 'ehr']`. Breadth first, so
 * the shortest chain wins.
 */
export function dependencyPath(from: SystemId, to: SystemId): SystemId[] | undefined {
  if (from === to) return undefined;
  const prev = new Map<SystemId, SystemId>();
  const queue: SystemId[] = [from];
  const seen = new Set<SystemId>([from]);
  while (queue.length > 0) {
    const cur = queue.shift() as SystemId;
    for (const next of systemById(cur).dependsOn) {
      if (seen.has(next)) continue;
      seen.add(next);
      prev.set(next, cur);
      if (next === to) {
        const path: SystemId[] = [to];
        let p: SystemId | undefined = cur;
        while (p !== undefined) {
          path.unshift(p);
          p = prev.get(p);
        }
        return path;
      }
      queue.push(next);
    }
  }
  return undefined;
}

/** Everything a system relies on, directly or through others. */
export function upstreamOf(id: SystemId): SystemId[] {
  return SYSTEM_IDS.filter((other) => dependencyPath(id, other) !== undefined);
}

/** Everything that relies on a system, directly or through others. */
export function downstreamOf(id: SystemId): SystemId[] {
  return SYSTEM_IDS.filter((other) => dependencyPath(other, id) !== undefined);
}

/** `Billing clearinghouse link depends on EHR interface engine, which depends on ChartWell EHR` */
export function describePath(path: readonly SystemId[]): string {
  const names = path.map((id) => systemById(id).name);
  if (names.length < 2) return names[0] ?? '';
  const [first, second, ...rest] = names;
  return `${first} depends on ${second}${rest.map((n) => `, which depends on ${n}`).join('')}`;
}
