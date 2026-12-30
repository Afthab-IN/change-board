/**
 * Risk scoring. Every answer carries a visible number of points; the total picks a band; a few floor
 * rules stop a dangerous combination from hiding behind a low total. Nothing here is a black box: the
 * CAB sees exactly the lines that make up the score.
 */

export type Downtime = 'none' | 'lt15' | 'lt60' | 'gt60';
export type Complexity = 'routine' | 'moderate' | 'complex';
export type Testing = 'full' | 'pilot' | 'none';
export type Backout = 'quick' | 'manual' | 'hard';
export type History = 'done_ok' | 'done_issues' | 'first';
export type YesNo = 'no' | 'yes';

/** The questions the requester answers. */
export interface RiskAnswers {
  downtime: Downtime;
  complexity: Complexity;
  testing: Testing;
  backout: Backout;
  history: History;
  security: YesNo;
  phi: YesNo;
}

export type Reach = 'one' | 'few' | 'many' | 'all';
export type UserImpact = 'none' | 'after_hours' | 'clinic_hours';

/** Facts the board works out from the change itself rather than asking. */
export interface DerivedRisk {
  reach: Reach;
  userImpact: UserImpact;
}

export type RiskInput = RiskAnswers & DerivedRisk;
export type RiskBand = 'low' | 'medium' | 'high';

interface Option<V extends string> {
  value: V;
  label: string;
  points: number;
}

export interface Question<K extends keyof RiskInput = keyof RiskInput> {
  id: K;
  text: string;
  help: string;
  derived: boolean;
  options: Option<RiskInput[K]>[];
}

export const QUESTIONS: Question[] = [
  {
    id: 'reach',
    text: 'How many sites does it touch?',
    help: 'Worked out from the sites on the change. The remote revenue cycle team counts as a site.',
    derived: true,
    options: [
      { value: 'one', label: 'One site', points: 0 },
      { value: 'few', label: 'Two or three sites', points: 2 },
      { value: 'many', label: 'Four to eight sites', points: 4 },
      { value: 'all', label: 'Nine or more sites', points: 6 },
    ],
  },
  {
    id: 'downtime',
    text: 'How long will the EHR or lab feeds be unavailable?',
    help: 'Clinical downtime weighs most: staff fall back to paper and results queue up.',
    derived: false,
    options: [
      { value: 'none', label: 'No clinical downtime', points: 0 },
      { value: 'lt15', label: 'Under 15 minutes', points: 3 },
      { value: 'lt60', label: '15 to 60 minutes', points: 6 },
      { value: 'gt60', label: 'More than an hour', points: 9 },
    ],
  },
  {
    id: 'userImpact',
    text: 'Will staff notice while the work happens?',
    help: 'Worked out from the window, the systems and the opening hours of the sites.',
    derived: true,
    options: [
      { value: 'none', label: 'No, nobody uses it directly', points: 0 },
      { value: 'after_hours', label: 'Yes, but outside opening hours', points: 1 },
      { value: 'clinic_hours', label: 'Yes, during opening hours', points: 4 },
    ],
  },
  {
    id: 'complexity',
    text: 'How involved is the work?',
    help: 'More steps and more parties mean more places for it to go wrong.',
    derived: false,
    options: [
      { value: 'routine', label: 'A few routine steps', points: 0 },
      { value: 'moderate', label: 'Several steps, one team', points: 2 },
      { value: 'complex', label: 'Many steps or a vendor involved', points: 4 },
    ],
  },
  {
    id: 'testing',
    text: 'How was it tested?',
    help: 'A pilot group counts as partial testing.',
    derived: false,
    options: [
      { value: 'full', label: 'In a test environment that matches production', points: 0 },
      { value: 'pilot', label: 'With a pilot group or partial test', points: 1 },
      { value: 'none', label: 'It cannot be tested first', points: 4 },
    ],
  },
  {
    id: 'backout',
    text: 'How quickly can it be undone?',
    help: 'Time from deciding to back out to being back where you started.',
    derived: false,
    options: [
      { value: 'quick', label: 'Under 15 minutes, scripted or a snapshot', points: 0 },
      { value: 'manual', label: 'Under an hour, by hand', points: 2 },
      { value: 'hard', label: 'Over an hour, or it cannot be undone', points: 5 },
    ],
  },
  {
    id: 'history',
    text: 'Have we done this before?',
    help: 'A change the team has already done cleanly is less risky.',
    derived: false,
    options: [
      { value: 'done_ok', label: 'Yes, without problems', points: 0 },
      { value: 'done_issues', label: 'Yes, but it caused problems', points: 2 },
      { value: 'first', label: 'No, first time', points: 3 },
    ],
  },
  {
    id: 'security',
    text: 'Does it change a security control?',
    help: 'Firewall rules, sign-in policy, MFA, device compliance, encryption, logging.',
    derived: false,
    options: [
      { value: 'no', label: 'No', points: 0 },
      { value: 'yes', label: 'Yes', points: 3 },
    ],
  },
  {
    id: 'phi',
    text: 'Does it touch systems or data holding patient information?',
    help: 'Anything that stores, moves or protects PHI.',
    derived: false,
    options: [
      { value: 'no', label: 'No', points: 0 },
      { value: 'yes', label: 'Yes', points: 3 },
    ],
  },
];

export const MAX_SCORE = QUESTIONS.reduce((s, q) => s + Math.max(...q.options.map((o) => o.points)), 0);

/** Totals at or above these numbers move up a band. */
export const BAND_THRESHOLDS = { medium: 10, high: 20 } as const;

export const FLOOR_RULES: { id: string; text: string; band: RiskBand; applies: (r: RiskInput) => boolean }[] =
  [
    {
      id: 'long-clinical-outage',
      text: 'More than an hour of clinical downtime is always high risk.',
      band: 'high',
      applies: (r) => r.downtime === 'gt60',
    },
    {
      id: 'untested-irreversible',
      text: 'A change that cannot be tested and cannot be undone quickly is always high risk.',
      band: 'high',
      applies: (r) => r.testing === 'none' && r.backout === 'hard',
    },
    {
      id: 'security-and-phi',
      text: 'A security control on a system with patient data is at least medium risk.',
      band: 'medium',
      applies: (r) => r.security === 'yes' && r.phi === 'yes',
    },
    {
      id: 'clinical-hours-outage',
      text: 'Clinical downtime during opening hours is at least medium risk.',
      band: 'medium',
      applies: (r) => r.downtime !== 'none' && r.userImpact === 'clinic_hours',
    },
  ];

const BAND_ORDER: RiskBand[] = ['low', 'medium', 'high'];
export const bandRank = (b: RiskBand) => BAND_ORDER.indexOf(b);
export const maxBand = (a: RiskBand, b: RiskBand): RiskBand => (bandRank(a) >= bandRank(b) ? a : b);

export function bandForScore(score: number): RiskBand {
  if (score >= BAND_THRESHOLDS.high) return 'high';
  if (score >= BAND_THRESHOLDS.medium) return 'medium';
  return 'low';
}

export interface RiskLine {
  question: string;
  answer: string;
  points: number;
  max: number;
  derived: boolean;
}

export interface RiskResult {
  score: number;
  max: number;
  band: RiskBand;
  /** The band from the score alone, before any floor rule. */
  scoreBand: RiskBand;
  lines: RiskLine[];
  floors: { id: string; text: string; band: RiskBand }[];
}

export function scoreRisk(input: RiskInput): RiskResult {
  const lines: RiskLine[] = QUESTIONS.map((q) => {
    const value = input[q.id];
    const opt = q.options.find((o) => o.value === value);
    if (!opt) throw new Error(`No option ${String(value)} for ${q.id}`);
    return {
      question: q.text,
      answer: opt.label,
      points: opt.points,
      max: Math.max(...q.options.map((o) => o.points)),
      derived: q.derived,
    };
  });
  const score = lines.reduce((s, l) => s + l.points, 0);
  const scoreBand = bandForScore(score);
  const floors = FLOOR_RULES.filter((f) => f.applies(input) && bandRank(f.band) > bandRank(scoreBand)).map(
    ({ id, text, band }) => ({ id, text, band }),
  );
  const band = floors.reduce<RiskBand>((b, f) => maxBand(b, f.band), scoreBand);
  return { score, max: MAX_SCORE, band, scoreBand, lines, floors };
}

export function reachForSiteCount(n: number): Reach {
  if (n >= 9) return 'all';
  if (n >= 4) return 'many';
  if (n >= 2) return 'few';
  return 'one';
}

export const BAND_LABEL: Record<RiskBand, string> = { low: 'Low', medium: 'Medium', high: 'High' };

export const DEFAULT_ANSWERS: RiskAnswers = {
  downtime: 'none',
  complexity: 'routine',
  testing: 'full',
  backout: 'quick',
  history: 'done_ok',
  security: 'no',
  phi: 'no',
};
