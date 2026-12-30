import { describe, expect, it } from 'vitest';
import { blackoutsBetween } from './calendar';
import type { PersonId } from './org';
import { et, mk, win } from './testkit';
import type { Change } from './types';
import {
  approve,
  cancel,
  complete,
  recordReview,
  reject,
  reschedule,
  start,
  submit,
  type Context,
} from './workflow';

const blackouts = blackoutsBetween('2026-12-01', '2027-03-31');
const NOW = et('2027-01-20 10:00');
const ctx = (actor: PersonId, all: Change[] = [], now = NOW): Context => ({ all, blackouts, now, actor });

function ok(r: ReturnType<typeof submit>): Change {
  if (!r.ok) throw new Error(r.error);
  return r.change;
}

const draft = (over: Partial<Change> = {}) =>
  mk({
    status: 'draft',
    submittedAt: undefined,
    systems: ['payroll'],
    sites: ['AVL'],
    requester: 'dferreira',
    implementer: 'tlindqvist',
    window: win('2027-02-03 19:00', 60),
    ...over,
  });

describe('submitting', () => {
  it('schedules a standard change straight away when it fits its template', () => {
    const c = draft({ type: 'standard', templateId: 'STD-10', requester: 'dferreira' });
    const out = ok(submit(c, ctx('tlindqvist')));
    expect(out.status).toBe('scheduled');
    expect(out.submittedAt).toBe(NOW);
    expect(out.log.at(-1)?.text).toBe('Submitted. Pre-approved under STD-10 and scheduled.');
  });

  it('refuses a standard change that does not fit, and says to raise a normal change', () => {
    const c = draft({ type: 'standard', templateId: 'STD-10', window: win('2027-02-03 19:00', 120) });
    const r = submit(c, ctx('tlindqvist'));
    expect(r).toEqual({
      ok: false,
      error:
        'Not eligible as a standard change: The window is 2h; STD-10 allows 1h. Raise it as a normal change.',
    });
  });

  it('refuses a standard change in a blackout', () => {
    const c = draft({ type: 'standard', templateId: 'STD-10', window: win('2027-01-28 19:00', 60) });
    const r = submit(c, ctx('tlindqvist'));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/blocker: Payroll run/);
  });

  it('sends a normal change to the CAB with its risk', () => {
    const out = ok(submit(draft(), ctx('dferreira')));
    expect(out.status).toBe('awaiting_approval');
    expect(out.log.at(-1)?.text).toMatch(
      /^Submitted as a normal change, risk low \(0 points\)\. Sent to the CAB\.$/,
    );
  });

  it('stops at the first missing field', () => {
    const r = submit(draft({ backoutPlan: '' }), ctx('dferreira'));
    expect(r).toEqual({
      ok: false,
      error: 'A backout plan is required: how you will undo it and how long that takes.',
    });
  });

  it('only submits drafts', () => {
    expect(submit(mk({ status: 'scheduled' }), ctx('rokoye')).ok).toBe(false);
  });
});

describe('approving', () => {
  const pending = () => ok(submit(draft(), ctx('dferreira')));

  it('schedules once every role has signed', () => {
    let c = pending();
    c = ok(approve(c, 'change_manager', ctx('rokoye')));
    expect(c.status).toBe('awaiting_approval');
    c = ok(approve(c, 'technical_reviewer', ctx('icastellanos'), 'Backout looks fine.'));
    expect(c.log.at(-1)?.text).toBe('Approved as technical reviewer. "Backout looks fine."');
    c = ok(approve(c, 'system_owner:dferreira', ctx('dferreira')));
    expect(c.status).toBe('scheduled');
    expect(c.log.at(-1)?.text).toBe('All approvals in and no blockers. Scheduled.');
  });

  it('refuses the implementer and anyone not eligible', () => {
    const c = pending();
    expect(approve(c, 'technical_reviewer', ctx('tlindqvist'))).toEqual({
      ok: false,
      error: 'Nobody can approve a change they are implementing.',
    });
    expect(approve(c, 'change_manager', ctx('spark')).ok).toBe(false);
    expect(approve(c, 'executive', ctx('gwhitcombe'))).toEqual({
      ok: false,
      error: 'That approval is not required for this change.',
    });
  });

  it('keeps a fully approved change waiting while a blocker remains', () => {
    let c = ok(submit(draft(), ctx('dferreira')));
    const clash = mk({ systems: ['payroll'], window: win('2027-02-03 19:30', 60), status: 'scheduled' });
    const all = [clash];
    c = ok(approve(c, 'change_manager', ctx('rokoye', all)));
    c = ok(approve(c, 'technical_reviewer', ctx('icastellanos', all)));
    c = ok(approve(c, 'system_owner:dferreira', ctx('dferreira', all)));
    expect(c.status).toBe('awaiting_approval');
  });

  it('needs a reason to reject, then closes the change', () => {
    const c = pending();
    expect(reject(c, 'change_manager', ctx('rokoye'), 'no')).toMatchObject({ ok: false });
    const out = ok(
      reject(c, 'change_manager', ctx('rokoye'), 'Clashes with the payroll audit; pick February.'),
    );
    expect(out.status).toBe('rejected');
    expect(out.approvals.at(-1)).toMatchObject({ decision: 'rejected', by: 'rokoye' });
  });
});

describe('rescheduling', () => {
  it('clears approvals and sends the change back to the CAB', () => {
    let c = ok(submit(draft(), ctx('dferreira')));
    c = ok(approve(c, 'change_manager', ctx('rokoye')));
    const moved = ok(reschedule(c, win('2027-02-10 19:00', 60), ctx('rokoye')));
    expect(moved.approvals).toEqual([]);
    expect(moved.status).toBe('awaiting_approval');
    expect(moved.log.at(-1)?.text).toBe(
      'Moved to Wed 10 Feb 2027, 19:00 to 20:00 EST. Approvals cleared for the CAB to look again.',
    );
  });

  it('re-checks a standard change against its template instead', () => {
    const c = ok(submit(draft({ type: 'standard', templateId: 'STD-10' }), ctx('tlindqvist')));
    expect(ok(reschedule(c, win('2027-02-10 19:00', 60), ctx('tlindqvist'))).status).toBe('scheduled');
    expect(reschedule(c, win('2027-02-10 19:00', 90), ctx('tlindqvist')).ok).toBe(false);
  });

  it('refuses a window in the past or one that ends before it starts', () => {
    const c = ok(submit(draft(), ctx('dferreira')));
    expect(reschedule(c, win('2027-01-19 19:00', 60), ctx('rokoye')).ok).toBe(false);
    expect(
      reschedule(c, { start: et('2027-02-10 19:00'), end: et('2027-02-10 18:00') }, ctx('rokoye')).ok,
    ).toBe(false);
  });
});

describe('doing the work and reviewing it', () => {
  const scheduled = mk({ status: 'scheduled', window: win('2027-01-20 09:00', 60), systems: ['backup'] });
  const later = et('2027-01-20 11:00');

  it('cannot start before the window opens', () => {
    expect(
      start(mk({ status: 'scheduled', window: win('2027-01-21 19:00', 60) }), ctx('tlindqvist')).ok,
    ).toBe(false);
    expect(ok(start(scheduled, ctx('tlindqvist'))).status).toBe('in_progress');
  });

  it('records a failure only with notes, and a rollback is never a success', () => {
    const input = {
      outcome: 'failed' as const,
      rolledBack: true,
      notes: '',
      start: scheduled.window.start,
      end: et('2027-01-20 10:30'),
    };
    expect(complete(scheduled, input, ctx('tlindqvist', [], later)).ok).toBe(false);
    expect(
      complete(
        scheduled,
        { ...input, outcome: 'successful', notes: 'Rolled back but fine.' },
        ctx('tlindqvist', [], later),
      ),
    ).toEqual({ ok: false, error: 'A rolled back change is not successful.' });
    const done = ok(
      complete(
        scheduled,
        { ...input, notes: 'Jobs failed to start on the new firmware.' },
        ctx('tlindqvist', [], later),
      ),
    );
    expect(done.status).toBe('completed');
    expect(done.log.at(-1)?.text).toBe(
      'Failed and rolled back. Post-implementation review required (the change failed).',
    );
  });

  it('refuses an end time in the future', () => {
    const input = {
      outcome: 'successful' as const,
      rolledBack: false,
      notes: '',
      start: scheduled.window.start,
      end: et('2027-01-20 12:00'),
    };
    expect(complete(scheduled, input, ctx('tlindqvist', [], later)).ok).toBe(false);
  });

  it('records a review once, with findings and actions', () => {
    const done = ok(
      complete(
        scheduled,
        {
          outcome: 'failed',
          rolledBack: true,
          notes: 'Jobs failed to start on the new firmware.',
          start: scheduled.window.start,
          end: et('2027-01-20 10:30'),
        },
        ctx('tlindqvist', [], later),
      ),
    );
    expect(recordReview(done, { findings: 'short', actions: 'none' }, ctx('rokoye', [], later)).ok).toBe(
      false,
    );
    const reviewed = ok(
      recordReview(
        done,
        {
          findings: 'Firmware needs the job service restarted after upgrade.',
          actions: 'Add a restart step.',
        },
        ctx('rokoye', [], later),
      ),
    );
    expect(reviewed.review?.by).toBe('rokoye');
    expect(
      recordReview(reviewed, { findings: 'again and again and again', actions: 'again again' }, ctx('rokoye'))
        .ok,
    ).toBe(false);
    expect(
      recordReview(scheduled, { findings: 'x'.repeat(30), actions: 'x'.repeat(30) }, ctx('rokoye')).ok,
    ).toBe(false);
  });

  it('cancels only work that has not started, with a reason', () => {
    expect(cancel(scheduled, 'no', ctx('rokoye')).ok).toBe(false);
    expect(ok(cancel(scheduled, 'Vendor pulled the release.', ctx('rokoye'))).status).toBe('cancelled');
    expect(
      cancel({ ...scheduled, status: 'in_progress' }, 'Vendor pulled the release.', ctx('rokoye')).ok,
    ).toBe(false);
  });
});
