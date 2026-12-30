/**
 * The change lifecycle as pure functions. Each action takes a change and returns either a new change
 * (with a log line) or the reason it is not allowed. Storage and UI sit on top of this.
 */
import type { Blackout } from './calendar';
import { nameOf, type PersonId } from './org';
import { assess, cannotApprove, validateForSubmit, ROLE_LABEL, TYPE_LABEL, templateById } from './policy';
import { reviewRequirement } from './review';
import { formatWindow, type Interval } from './time';
import type { Change, Outcome } from './types';

export type Result = { ok: true; change: Change } | { ok: false; error: string };

export interface Context {
  all: readonly Change[];
  blackouts: readonly Blackout[];
  now: number;
  actor: PersonId;
}

const log = (c: Change, ctx: Context, text: string): Change => ({
  ...c,
  log: [...c.log, { at: ctx.now, by: ctx.actor, text }],
});

const fail = (error: string): Result => ({ ok: false, error });

export const STATUS_LABEL: Record<Change['status'], string> = {
  draft: 'Draft',
  awaiting_approval: 'Awaiting CAB',
  scheduled: 'Scheduled',
  in_progress: 'In progress',
  completed: 'Completed',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

/** Move an approved change to scheduled once nothing blocks it. */
function settle(c: Change, ctx: Context): Change {
  if (c.status !== 'awaiting_approval') return c;
  const a = assess(c, ctx.all, ctx.blackouts, ctx.now);
  if (!a.approvals.complete || a.blockers.length > 0) return c;
  return log({ ...c, status: 'scheduled' }, ctx, 'All approvals in and no blockers. Scheduled.');
}

export function submit(c: Change, ctx: Context): Result {
  if (c.status !== 'draft') return fail('Only a draft can be submitted.');
  const errors = validateForSubmit(c, ctx.now);
  const first = Object.values(errors)[0];
  if (first) return fail(first);
  const submitted: Change = { ...c, submittedAt: ctx.now };
  const a = assess(submitted, ctx.all, ctx.blackouts, ctx.now);
  if (c.type === 'standard') {
    if (a.standardIssues.length > 0)
      return fail(`Not eligible as a standard change: ${a.standardIssues[0]} Raise it as a normal change.`);
    if (a.blockers.length > 0)
      return fail(`A standard change cannot go ahead with a blocker: ${a.blockers[0]?.title}.`);
    const t = templateById(c.templateId);
    return {
      ok: true,
      change: log(
        { ...submitted, status: 'scheduled' },
        ctx,
        `Submitted. Pre-approved under ${t?.id} and scheduled.`,
      ),
    };
  }
  const next = log(
    { ...submitted, status: 'awaiting_approval' },
    ctx,
    `Submitted as a ${TYPE_LABEL[c.type].toLowerCase()} change, risk ${a.risk.band} (${a.risk.score} points). ${
      c.type === 'emergency' ? 'Sent to the Emergency CAB.' : 'Sent to the CAB.'
    }`,
  );
  return { ok: true, change: settle(next, ctx) };
}

export function approve(c: Change, key: string, ctx: Context, note?: string): Result {
  const a = assess(c, ctx.all, ctx.blackouts, ctx.now);
  const req = a.approvals.required.find((r) => r.key === key);
  if (!req) return fail('That approval is not required for this change.');
  const why = cannotApprove(c, req, ctx.actor);
  if (why) return fail(why);
  const approved = log(
    {
      ...c,
      approvals: [
        ...c.approvals,
        {
          key,
          role: req.role,
          by: ctx.actor,
          at: ctx.now,
          decision: 'approved',
          note: note?.trim() || undefined,
        },
      ],
    },
    ctx,
    `Approved as ${ROLE_LABEL[req.role].toLowerCase()}.${note?.trim() ? ` "${note.trim()}"` : ''}`,
  );
  return { ok: true, change: settle(approved, ctx) };
}

export function reject(c: Change, key: string, ctx: Context, note: string): Result {
  if (note.trim().length < 10) return fail('Say why the change is rejected, so the requester can fix it.');
  const a = assess(c, ctx.all, ctx.blackouts, ctx.now);
  const req = a.approvals.required.find((r) => r.key === key);
  if (!req) return fail('That approval is not required for this change.');
  const why = cannotApprove(c, req, ctx.actor);
  if (why) return fail(why);
  return {
    ok: true,
    change: log(
      {
        ...c,
        status: 'rejected',
        approvals: [
          ...c.approvals,
          { key, role: req.role, by: ctx.actor, at: ctx.now, decision: 'rejected', note: note.trim() },
        ],
      },
      ctx,
      `Rejected as ${ROLE_LABEL[req.role].toLowerCase()}: "${note.trim()}"`,
    ),
  };
}

/**
 * A new window is a new decision: approvals are cleared and the change goes back to the CAB. A standard
 * change is re-checked against its template instead.
 */
export function reschedule(c: Change, window: Interval, ctx: Context): Result {
  if (!['draft', 'awaiting_approval', 'scheduled'].includes(c.status))
    return fail('Only a change that has not started can be moved.');
  if (!(window.end > window.start)) return fail('The window must end after it starts.');
  if (window.start < ctx.now && c.type !== 'emergency') return fail('Pick a window in the future.');
  const moved: Change = { ...c, window };
  if (c.status === 'draft')
    return { ok: true, change: log(moved, ctx, `Window set to ${formatWindow(window)}.`) };
  const a = assess(moved, ctx.all, ctx.blackouts, ctx.now);
  if (c.type === 'standard') {
    if (a.standardIssues.length > 0) return fail(`Not eligible as a standard change: ${a.standardIssues[0]}`);
    if (a.blockers.length > 0) return fail(`The new window has a blocker: ${a.blockers[0]?.title}.`);
    return { ok: true, change: log(moved, ctx, `Moved to ${formatWindow(window)}.`) };
  }
  const cleared = c.approvals.length > 0;
  const next = log(
    { ...moved, status: 'awaiting_approval', approvals: [] },
    ctx,
    `Moved to ${formatWindow(window)}.${cleared ? ' Approvals cleared for the CAB to look again.' : ''}`,
  );
  return { ok: true, change: settle(next, ctx) };
}

export function start(c: Change, ctx: Context): Result {
  if (c.status !== 'scheduled') return fail('Only a scheduled change can start.');
  if (ctx.now < c.window.start - 15 * 60_000) return fail('The window has not opened yet.');
  return { ok: true, change: log({ ...c, status: 'in_progress' }, ctx, 'Work started.') };
}

export interface CompletionInput {
  outcome: Outcome;
  rolledBack: boolean;
  notes: string;
  start: number;
  end: number;
}

export function complete(c: Change, input: CompletionInput, ctx: Context): Result {
  if (c.status !== 'in_progress' && c.status !== 'scheduled')
    return fail('Only a change in progress can be completed.');
  if (ctx.now < c.window.start - 15 * 60_000) return fail('The window has not opened yet.');
  if (input.end <= input.start) return fail('The work must end after it starts.');
  if (input.end > ctx.now) return fail('The end time cannot be in the future.');
  if (input.outcome !== 'successful' && input.notes.trim().length < 15)
    return fail('Describe what went wrong and what you did about it.');
  if (input.rolledBack && input.outcome === 'successful')
    return fail('A rolled back change is not successful.');
  const done: Change = {
    ...c,
    status: 'completed',
    implementation: { ...input, notes: input.notes.trim(), by: ctx.actor },
  };
  const outcome =
    input.outcome === 'failed'
      ? input.rolledBack
        ? 'Failed and rolled back'
        : 'Failed, fixed forward'
      : input.outcome === 'issues'
        ? 'Completed with issues'
        : 'Completed successfully';
  const band = assess(done, ctx.all, ctx.blackouts, ctx.now).risk.band;
  const req = reviewRequirement(done, band);
  return {
    ok: true,
    change: log(
      done,
      ctx,
      `${outcome}.${req.required ? ` Post-implementation review required (${req.reasons.join(', ').toLowerCase()}).` : ''}`,
    ),
  };
}

export function recordReview(c: Change, input: { findings: string; actions: string }, ctx: Context): Result {
  if (!c.implementation) return fail('Record the outcome before the review.');
  if (c.review) return fail('The review is already recorded.');
  if (input.findings.trim().length < 20)
    return fail('Write down what happened and why, in at least 20 characters.');
  if (input.actions.trim().length < 10) return fail('List the follow-up actions, or say there are none.');
  return {
    ok: true,
    change: log(
      {
        ...c,
        review: {
          at: ctx.now,
          by: ctx.actor,
          findings: input.findings.trim(),
          actions: input.actions.trim(),
        },
      },
      ctx,
      'Post-implementation review recorded.',
    ),
  };
}

export function cancel(c: Change, reason: string, ctx: Context): Result {
  if (!['draft', 'awaiting_approval', 'scheduled'].includes(c.status))
    return fail('Only a change that has not started can be cancelled.');
  if (reason.trim().length < 5) return fail('Say why it is cancelled.');
  return {
    ok: true,
    change: log({ ...c, status: 'cancelled' }, ctx, `Cancelled by ${nameOf(ctx.actor)}: "${reason.trim()}"`),
  };
}
