import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  assess,
  cannotApprove,
  ROLE_LABEL,
  MIN_DISTINCT_APPROVERS,
  templateById,
  type Assessment,
} from '../domain/policy';
import { downstreamOf, nameOf, personById, systemById, siteById, upstreamOf } from '../domain/org';
import { reviewDueDate, reviewRequirement, reviewStatus, REVIEW_LABEL } from '../domain/review';
import {
  formatDateKey,
  formatDateTime,
  formatDuration,
  formatWindow,
  fromLocalInput,
  toLocalInput,
  zoneAbbrev,
  formatClock,
  formatDay,
} from '../domain/time';
import type { Change, Outcome } from '../domain/types';
import {
  approve,
  cancel,
  complete,
  recordReview,
  reject,
  reschedule,
  start,
  submit,
  STATUS_LABEL,
} from '../domain/workflow';
import { ConflictList, Field, Flap, RiskMark, StatusTag, SystemNames, TypeLabel } from '../components/ui';
import { download } from '../lib/download';
import { sitesLabel } from '../lib/labels';
import { useStore } from '../state/store';
import { NotFound } from './NotFound';

function ErrorLine({ error }: { error?: string }) {
  return error ? (
    <p className="form-error" role="alert">
      {error}
    </p>
  ) : null;
}

function Approvals({ c, a }: { c: Change; a: Assessment }) {
  const { settings, run } = useStore();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();
  const me = settings.actingAs;
  if (c.type === 'standard') {
    const t = templateById(c.templateId);
    return (
      <p>
        Pre-approved: this is standard change template <Link to="/policy#catalogue">{t?.id}</Link> ({t?.title}
        ). The CAB approved the template; each use is logged and checked against its limits.
      </p>
    );
  }
  const decided = (key: string) => c.approvals.filter((x) => x.key === key);
  return (
    <div>
      <p className="muted">
        {c.type === 'emergency' ? 'Emergency CAB.' : 'Change Advisory Board.'} Every role must sign, from at
        least {MIN_DISTINCT_APPROVERS} different people, and nobody signs for work they are doing. You are
        acting as <strong>{nameOf(me)}</strong>.
      </p>
      <ul className="approvals">
        {a.approvals.required.map((r) => {
          const done = decided(r.key);
          const why = cannotApprove(c, r, me);
          return (
            <li key={r.key} className={done.some((d) => d.decision === 'approved') ? 'approved' : 'pending'}>
              <div className="ap-role">
                <strong>{ROLE_LABEL[r.role]}</strong>
                <span>{r.candidates.map(nameOf).join(' or ') || 'Nobody eligible'}</span>
              </div>
              <p className="ap-reason">{r.reason}</p>
              <div className="ap-state">
                {done.length > 0 ? (
                  done.map((d) => (
                    <p key={`${d.by}-${d.at}`} className={d.decision === 'approved' ? 'ap-yes' : 'ap-no'}>
                      {d.decision === 'approved' ? 'Approved' : 'Rejected'} by {nameOf(d.by)},{' '}
                      {formatDateTime(d.at)}
                      {d.retrospective ? ' (given by phone, recorded afterwards)' : ''}
                      {d.note ? <span className="ap-note">"{d.note}"</span> : null}
                    </p>
                  ))
                ) : c.status === 'awaiting_approval' ? (
                  why ? (
                    <p className="muted small">{why}</p>
                  ) : (
                    <div className="ap-actions">
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => {
                          setError(run((ctx) => approve(c, r.key, ctx, note)));
                          setNote('');
                        }}
                      >
                        Approve as {ROLE_LABEL[r.role].toLowerCase()}
                      </button>
                      <button
                        type="button"
                        className="btn small ghost"
                        onClick={() => setError(run((ctx) => reject(c, r.key, ctx, note)))}
                      >
                        Reject
                      </button>
                    </div>
                  )
                ) : (
                  <p className="muted small">Not signed</p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {c.status === 'awaiting_approval' && a.approvals.required.some((r) => !cannotApprove(c, r, me)) ? (
        <Field
          id="ap-note"
          label="Note with your decision"
          hint="Optional when approving. Required to reject."
        >
          <textarea id="ap-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      ) : null}
      <ErrorLine error={error} />
      {c.status === 'awaiting_approval' && a.approvals.complete && a.blockers.length > 0 ? (
        <p className="callout">
          Every approval is in, but the change cannot be scheduled while a blocker remains. Move the window.
        </p>
      ) : null}
    </div>
  );
}

function Reschedule({ c }: { c: Change }) {
  const { run, changes, blackouts, now } = useStore();
  const [startValue, setStart] = useState(toLocalInput(c.window.start));
  const [endValue, setEnd] = useState(toLocalInput(c.window.end));
  const [error, setError] = useState<string>();
  const s = fromLocalInput(startValue);
  const e = fromLocalInput(endValue);
  const preview =
    s !== undefined && e !== undefined && e > s
      ? assess({ ...c, window: { start: s, end: e } }, changes, blackouts, now)
      : undefined;
  const changed = s !== c.window.start || e !== c.window.end;
  const onSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    if (s === undefined || e === undefined) return setError('Set a start and an end.');
    const err = run((ctx) => reschedule(c, { start: s, end: e }, ctx));
    setError(err);
  };
  return (
    <form onSubmit={onSubmit} className="stack">
      <div className="row2">
        <Field id="rs-start" label="New start (Eastern)">
          <input
            id="rs-start"
            type="datetime-local"
            value={startValue}
            onChange={(ev) => setStart(ev.target.value)}
          />
        </Field>
        <Field id="rs-end" label="New end (Eastern)">
          <input
            id="rs-end"
            type="datetime-local"
            value={endValue}
            onChange={(ev) => setEnd(ev.target.value)}
          />
        </Field>
      </div>
      {changed && preview ? (
        <div className="preview" aria-live="polite">
          <p className="small">
            <strong>At the new time:</strong>{' '}
            {preview.blockers.length === 0 && preview.warnings.length === 0
              ? 'no conflicts.'
              : `${preview.blockers.length} blocker${preview.blockers.length === 1 ? '' : 's'}, ${preview.warnings.length} warning${preview.warnings.length === 1 ? '' : 's'}.`}
          </p>
          <ConflictList conflicts={preview.conflicts} empty="" />
        </div>
      ) : null}
      <ErrorLine error={error} />
      <div>
        <button type="submit" className="btn" disabled={!changed}>
          Move the window
        </button>
        {c.type !== 'standard' && c.approvals.length > 0 ? (
          <span className="muted small"> Approvals will be cleared.</span>
        ) : null}
      </div>
    </form>
  );
}

function Outcome({ c }: { c: Change }) {
  const { run, now } = useStore();
  const [outcome, setOutcome] = useState<Outcome>('successful');
  const [rolledBack, setRolledBack] = useState(false);
  const [startValue, setStart] = useState(toLocalInput(c.window.start));
  const [endValue, setEnd] = useState(toLocalInput(Math.min(now, c.window.end)));
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string>();
  const onSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    const s = fromLocalInput(startValue);
    const e = fromLocalInput(endValue);
    if (s === undefined || e === undefined) return setError('Set when the work started and ended.');
    setError(run((ctx) => complete(c, { outcome, rolledBack, notes, start: s, end: e }, ctx)));
  };
  return (
    <form onSubmit={onSubmit} className="stack">
      <fieldset className="choice">
        <legend>Outcome</legend>
        {(
          [
            ['successful', 'Successful', 'Done as planned, no user impact.'],
            [
              'issues',
              'Done with issues',
              'Finished, but something needed fixing on the night or the next day.',
            ],
            ['failed', 'Failed', 'Did not achieve its goal, or caused an incident.'],
          ] as const
        ).map(([v, l, h]) => (
          <label key={v} className="choice-opt">
            <input
              type="radio"
              name="outcome"
              value={v}
              checked={outcome === v}
              onChange={() => setOutcome(v)}
            />
            <span>
              <strong>{l}</strong>
              <span className="hint">{h}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <label className="check">
        <input type="checkbox" checked={rolledBack} onChange={(e) => setRolledBack(e.target.checked)} />
        The backout plan was used (rolled back)
      </label>
      <div className="row2">
        <Field id="oc-start" label="Work started (Eastern)">
          <input
            id="oc-start"
            type="datetime-local"
            value={startValue}
            onChange={(e) => setStart(e.target.value)}
          />
        </Field>
        <Field id="oc-end" label="Work ended (Eastern)">
          <input
            id="oc-end"
            type="datetime-local"
            value={endValue}
            onChange={(e) => setEnd(e.target.value)}
          />
        </Field>
      </div>
      <Field
        id="oc-notes"
        label="Implementation notes"
        hint="Required unless it went cleanly: what happened and what you did."
      >
        <textarea id="oc-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <ErrorLine error={error} />
      <div>
        <button type="submit" className="btn">
          Record the outcome
        </button>
      </div>
    </form>
  );
}

function ReviewForm({ c }: { c: Change }) {
  const { run } = useStore();
  const [findings, setFindings] = useState('');
  const [actions, setActions] = useState('');
  const [error, setError] = useState<string>();
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        setError(run((ctx) => recordReview(c, { findings, actions }, ctx)));
      }}
    >
      <Field
        id="rv-findings"
        label="What happened and why"
        hint="Blameless: describe the conditions, not the person."
      >
        <textarea id="rv-findings" rows={3} value={findings} onChange={(e) => setFindings(e.target.value)} />
      </Field>
      <Field id="rv-actions" label="Follow-up actions">
        <textarea id="rv-actions" rows={2} value={actions} onChange={(e) => setActions(e.target.value)} />
      </Field>
      <ErrorLine error={error} />
      <div>
        <button type="submit" className="btn">
          Record the review
        </button>
      </div>
    </form>
  );
}

function CancelForm({ c }: { c: Change }) {
  const { run } = useStore();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  return (
    <form
      className="inline-form"
      onSubmit={(e) => {
        e.preventDefault();
        setError(run((ctx) => cancel(c, reason, ctx)));
      }}
    >
      <Field id="cx-reason" label="Reason for cancelling">
        <input id="cx-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <button type="submit" className="btn ghost">
        Cancel this change
      </button>
      <ErrorLine error={error} />
    </form>
  );
}

export function ChangeDetail() {
  const { id = '' } = useParams();
  const { byId, assessmentOf, run, now, settings } = useStore();
  const navigate = useNavigate();
  const [actionError, setActionError] = useState<string>();
  const c = byId.get(id);
  if (!c)
    return (
      <NotFound
        title={`No change with the ID ${id}`}
        body="It may have been mistyped, or the demo data was reset."
      />
    );
  const a = assessmentOf(c);
  const review = reviewStatus(c, a.risk.band, now);
  const reviewReq = reviewRequirement(c, a.risk.band);
  const upstream = c.systems
    .flatMap((s) => upstreamOf(s))
    .filter((s, i, all) => all.indexOf(s) === i && !c.systems.includes(s));
  const downstream = c.systems
    .flatMap((s) => downstreamOf(s))
    .filter((s, i, all) => all.indexOf(s) === i && !c.systems.includes(s));
  const notStarted = ['draft', 'awaiting_approval', 'scheduled'].includes(c.status);
  const windowOpen = now >= c.window.start - 15 * 60_000;

  return (
    <article className="page detail">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/changes">Register</Link> <span aria-hidden="true">/</span>{' '}
        <span className="mono">{c.id}</span>
      </nav>

      <header className="detail-head">
        <div className="dh-strip">
          <span className="dh-time">
            <span className="dh-day">{formatDay(c.window.start)}</span>
            <Flap text={formatClock(c.window.start)} size="lg" />
          </span>
          <span className="dh-dest">
            <span className="dh-id">{c.id}</span>
            <span className="dh-system">
              <SystemNames systems={c.systems} />
            </span>
          </span>
          <span className="dh-status">
            <StatusTag c={c} a={a} />
          </span>
        </div>
        <h1>{c.title}</h1>
        <p className="dh-meta">
          <TypeLabel type={c.type} />
          <RiskMark band={a.risk.band} score={a.risk.score} />
          <span>{formatWindow(c.window)}</span>
          <span>{formatDuration(c.window.end - c.window.start)}</span>
          <span>{sitesLabel(c)}</span>
        </p>
        <div className="dh-actions">
          {c.status === 'draft' ? (
            <>
              <Link className="btn ghost" to={`/changes/${c.id}/edit`}>
                Edit draft
              </Link>
              <button
                type="button"
                className="btn yellow"
                onClick={() => setActionError(run((ctx) => submit(c, ctx)))}
              >
                Submit to the{' '}
                {c.type === 'standard' ? 'catalogue check' : c.type === 'emergency' ? 'ECAB' : 'CAB'}
              </button>
            </>
          ) : null}
          {c.status === 'scheduled' ? (
            <button
              type="button"
              className="btn"
              disabled={!windowOpen}
              onClick={() => setActionError(run((ctx) => start(c, ctx)))}
              title={windowOpen ? undefined : 'The window has not opened yet'}
            >
              Start the work
            </button>
          ) : null}
          <button type="button" className="btn ghost" onClick={() => window.print()}>
            Print change record
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() =>
              download(
                `${c.id}.json`,
                JSON.stringify({ change: c, assessment: a }, null, 2),
                'application/json',
              )
            }
          >
            Export JSON
          </button>
        </div>
        <ErrorLine error={actionError} />
        {c.status === 'draft' && actionError ? (
          <p className="muted small">
            <button type="button" className="link-btn" onClick={() => navigate(`/changes/${c.id}/edit`)}>
              Fix it in the draft
            </button>
          </p>
        ) : null}
      </header>

      <div className="detail-grid">
        <div className="detail-main">
          <section aria-labelledby="conf-title" className="block">
            <h2 id="conf-title">
              Conflicts{' '}
              <span className="count">
                {a.blockers.length} blocker{a.blockers.length === 1 ? '' : 's'}, {a.warnings.length} warning
                {a.warnings.length === 1 ? '' : 's'}
              </span>
            </h2>
            <ConflictList
              conflicts={a.conflicts}
              empty={
                c.status === 'rejected' || c.status === 'cancelled'
                  ? 'This change no longer holds its window.'
                  : 'No overlapping changes, blackouts or opening hours. The window is clear.'
              }
            />
            {a.standardIssues.length > 0 ? (
              <div className="callout">
                <p>
                  <strong>Not eligible as a standard change.</strong>
                </p>
                <ul>
                  {a.standardIssues.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {a.lead.late && c.status !== 'completed' ? (
              <p className="callout">
                Late submission: {a.lead.businessDays} business day{a.lead.businessDays === 1 ? '' : 's'}{' '}
                before the window. Policy asks for {a.lead.required} for a {a.risk.band}-risk normal change.
                The CAB can accept it as late or move the window.
              </p>
            ) : null}
          </section>

          <section aria-labelledby="ap-title" className="block">
            <h2 id="ap-title">
              Approvals{' '}
              {c.type !== 'standard' ? (
                <span className="count">
                  {a.approvals.approved.length} of {a.approvals.required.length}
                </span>
              ) : null}
            </h2>
            <Approvals c={c} a={a} />
          </section>

          <section aria-labelledby="risk-title" className="block">
            <h2 id="risk-title">
              Risk{' '}
              <span className="count">
                {a.risk.score} of {a.risk.max} points
              </span>
            </h2>
            <table className="timetable compact">
              <thead>
                <tr>
                  <th scope="col">Question</th>
                  <th scope="col">Answer</th>
                  <th scope="col" className="num">
                    Points
                  </th>
                </tr>
              </thead>
              <tbody>
                {a.risk.lines.map((l) => (
                  <tr key={l.question}>
                    <td>
                      {l.question}
                      {l.derived ? <span className="t-sub">Worked out from the change</span> : null}
                    </td>
                    <td>{l.answer}</td>
                    <td className="num">
                      {l.points}
                      <span className="muted"> / {l.max}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" colSpan={2}>
                    Total, banded low under 10, medium 10 to 19, high 20 or more
                  </th>
                  <td className="num">
                    <strong>{a.risk.score}</strong>
                  </td>
                </tr>
              </tfoot>
            </table>
            {a.risk.floors.map((f) => (
              <p key={f.id} className="callout">
                Raised to {f.band}: {f.text}
              </p>
            ))}
          </section>

          <section aria-labelledby="plan-title" className="block">
            <h2 id="plan-title">Plan</h2>
            <dl className="plan">
              <dt>What and why</dt>
              <dd>{c.description}</dd>
              <dt>Backout plan</dt>
              <dd>{c.backoutPlan || <span className="muted">Not written yet</span>}</dd>
              <dt>Test evidence</dt>
              <dd>{c.testEvidence || <span className="muted">Not written yet</span>}</dd>
              {c.type === 'emergency' ? (
                <>
                  <dt>Incident</dt>
                  <dd className="mono">{c.incident || 'Missing'}</dd>
                  <dt>Why it could not wait</dt>
                  <dd>{c.justification}</dd>
                </>
              ) : null}
            </dl>
          </section>

          {c.status === 'in_progress' || (c.status === 'scheduled' && windowOpen) ? (
            <section aria-labelledby="oc-title" className="block">
              <h2 id="oc-title">Record the outcome</h2>
              <Outcome c={c} />
            </section>
          ) : null}

          {c.implementation ? (
            <section aria-labelledby="impl-title" className="block">
              <h2 id="impl-title">Implementation</h2>
              <dl className="plan">
                <dt>Outcome</dt>
                <dd>
                  <StatusTag c={c} a={a} />
                </dd>
                <dt>Work</dt>
                <dd>
                  {formatDateTime(c.implementation.start)} to {formatDateTime(c.implementation.end)}{' '}
                  {zoneAbbrev(c.implementation.end)},{' '}
                  {formatDuration(c.implementation.end - c.implementation.start)}
                  {c.implementation.end > c.window.end ? (
                    <span className="t-sub">
                      Overran the window by {formatDuration(c.implementation.end - c.window.end)}
                    </span>
                  ) : null}
                </dd>
                <dt>Notes</dt>
                <dd>{c.implementation.notes || <span className="muted">No issues recorded.</span>}</dd>
              </dl>
            </section>
          ) : null}

          {reviewReq.required ? (
            <section aria-labelledby="review-title" className="block" id="review">
              <h2 id="review-title">
                Post-implementation review <span className="count">{REVIEW_LABEL[review]}</span>
              </h2>
              <p className="muted">
                Required: {reviewReq.reasons.join(', ').toLowerCase()}.
                {c.implementation
                  ? ` Due by the end of ${formatDateKey(reviewDueDate(c.implementation.end))} (5 business days).`
                  : ''}
              </p>
              {c.review ? (
                <dl className="plan">
                  <dt>Findings</dt>
                  <dd>{c.review.findings}</dd>
                  <dt>Actions</dt>
                  <dd>{c.review.actions}</dd>
                  <dt>Recorded</dt>
                  <dd>
                    {nameOf(c.review.by)}, {formatDateTime(c.review.at)}
                  </dd>
                </dl>
              ) : c.implementation ? (
                <ReviewForm c={c} />
              ) : null}
            </section>
          ) : null}

          {notStarted && c.status !== 'draft' ? (
            <section aria-labelledby="rs-title" className="block no-print">
              <h2 id="rs-title">Move the window</h2>
              <Reschedule key={`${c.window.start}-${c.window.end}`} c={c} />
            </section>
          ) : null}

          {notStarted ? (
            <section aria-labelledby="cx-title" className="block no-print">
              <h2 id="cx-title">Cancel</h2>
              <CancelForm c={c} />
            </section>
          ) : null}
        </div>

        <aside className="detail-side" aria-label="Facts">
          <dl className="facts">
            <dt>Status</dt>
            <dd>{STATUS_LABEL[c.status]}</dd>
            <dt>Requested by</dt>
            <dd>
              {nameOf(c.requester)}
              <span className="t-sub">{personById(c.requester).title}</span>
            </dd>
            <dt>Implementer</dt>
            <dd>
              {nameOf(c.implementer)}
              <span className="t-sub">{personById(c.implementer).title}</span>
            </dd>
            <dt>Systems</dt>
            <dd>
              {c.systems.map((s) => (
                <span key={s} className="t-line">
                  {systemById(s).name}
                  <span className="t-sub">Owner: {nameOf(systemById(s).owner)}</span>
                </span>
              ))}
            </dd>
            <dt>Depends on</dt>
            <dd>{upstream.length ? upstream.map((s) => systemById(s).name).join(', ') : 'Nothing else'}</dd>
            <dt>Relied on by</dt>
            <dd>
              {downstream.length ? downstream.map((s) => systemById(s).name).join(', ') : 'Nothing else'}
            </dd>
            <dt>Sites</dt>
            <dd>{c.sites.map((s) => siteById(s).name).join(', ')}</dd>
            <dt>Submitted</dt>
            <dd>
              {c.submittedAt ? formatDateTime(c.submittedAt) : 'Not yet'}
              {c.submittedAt && c.type !== 'emergency' ? (
                <span className="t-sub">
                  {a.lead.businessDays} business days before the window
                  {a.lead.required ? `, policy ${a.lead.required}` : ''}
                </span>
              ) : null}
            </dd>
            {c.templateId ? (
              <>
                <dt>Template</dt>
                <dd>{c.templateId}</dd>
              </>
            ) : null}
          </dl>
          <section aria-labelledby="log-title" className="log">
            <h2 id="log-title">History</h2>
            <ol>
              {[...c.log].reverse().map((l, i) => (
                <li key={`${l.at}-${i}`}>
                  <span className="log-at">{formatDateTime(l.at)}</span>
                  <span className="log-by">{nameOf(l.by)}</span>
                  <span>{l.text}</span>
                </li>
              ))}
            </ol>
          </section>
          <p className="muted small no-print">Acting as {nameOf(settings.actingAs)}.</p>
        </aside>
      </div>
    </article>
  );
}
