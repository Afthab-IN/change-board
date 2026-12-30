import { Link } from 'react-router-dom';
import { sitesLabel } from '../lib/labels';
import { reviewDueDate, reviewStatus, REVIEW_LABEL } from '../domain/review';
import { describeSpan } from '../domain/conflicts';
import { DAY, formatClock, formatDateKey, formatDay } from '../domain/time';
import type { Change } from '../domain/types';
import { Flap, RiskMark, SystemNames, TypeMark, statusLine } from '../components/ui';
import { useStore } from '../state/store';

const LIVE: Change['status'][] = ['awaiting_approval', 'scheduled', 'in_progress'];

function StartHere({ onHide }: { onHide: () => void }) {
  return (
    <section className="start-here" aria-labelledby="start-here-title">
      <div>
        <h2 id="start-here-title">Start here</h2>
        <p>
          Every change to Cedarline Health's systems (firewalls, the EHR, Wi-Fi, payroll) goes through this
          board before anyone touches production. It scores the risk with visible weights, checks the window
          against other work, blackout periods and clinic hours, collects the right approvals, and measures
          how changes turn out.
        </p>
      </div>
      <ol className="try-list">
        <li>
          Open the <Link to="/changes?status=blocked">blocked changes</Link>. Each one says exactly what it
          clashes with and why.
        </li>
        <li>
          Switch <strong>Acting as</strong> to Leilani Brooks and approve the EHR update. The implementer
          cannot approve their own work.
        </li>
        <li>
          <Link to="/changes/new">Raise a change</Link> and watch the risk score, conflicts and approvers
          update as you type.
        </li>
        <li>
          See the <Link to="/metrics">metrics</Link>: failed and emergency change rates, lead time, and the
          SOC 2, ISO 27001 and HIPAA controls they evidence.
        </li>
      </ol>
      <button type="button" className="btn ghost" onClick={onHide}>
        Got it, hide this
      </button>
    </section>
  );
}

export function Board() {
  const { changes, now, assessmentOf, settings, setSetting, blackouts } = useStore();
  const upcoming = changes
    .filter((c) => LIVE.includes(c.status))
    .sort((a, b) => a.window.start - b.window.start);
  const drafts = changes.filter((c) => c.status === 'draft');
  const blocked = upcoming.filter((c) => assessmentOf(c).blockers.length > 0);
  const waiting = upcoming.filter((c) => c.status === 'awaiting_approval');
  const arrivals = changes
    .filter((c) => c.implementation && c.implementation.end > now - 10 * DAY)
    .sort((a, b) => (b.implementation?.end ?? 0) - (a.implementation?.end ?? 0));
  const reviews = changes
    .map((c) => ({ c, st: reviewStatus(c, assessmentOf(c).risk.band, now) }))
    .filter((x) => x.st === 'open' || x.st === 'due_today' || x.st === 'overdue');
  const nextBlackouts = blackouts.filter((b) => b.end > now && b.start < now + 28 * DAY);

  return (
    <div className="board-page">
      {!settings.startHereHidden ? <StartHere onHide={() => setSetting('startHereHidden', true)} /> : null}

      <section className="board" aria-labelledby="board-title">
        <div className="board-head">
          <h1 id="board-title">Departures</h1>
          <p className="board-sub">
            Planned changes from {formatDay(now)}. Times are Eastern.
            {settings.startHereHidden ? (
              <button type="button" className="link-btn" onClick={() => setSetting('startHereHidden', false)}>
                What is this?
              </button>
            ) : null}
          </p>
        </div>
        <div className="board-cols" aria-hidden="true">
          <span>Window</span>
          <span>Change</span>
          <span>System and work</span>
          <span>Type</span>
          <span>Risk</span>
          <span>Sites</span>
          <span>Status</span>
        </div>
        {upcoming.length === 0 ? (
          <p className="board-empty">No changes planned. The board is clear.</p>
        ) : (
          <ol className="board-rows">
            {upcoming.map((c) => {
              const a = assessmentOf(c);
              const s = statusLine(c, a);
              return (
                <li key={c.id} className={`board-row tone-${s.tone}`}>
                  <span className="b-time">
                    <span className="b-day">{formatDay(c.window.start)}</span>
                    <Flap text={formatClock(c.window.start)} size="sm" />
                  </span>
                  <span className="b-id">{c.id}</span>
                  <span className="b-dest">
                    <Link to={`/changes/${c.id}`} className="b-link">
                      <span className="b-system">
                        <SystemNames systems={c.systems} short />
                      </span>
                      <span className="b-via">{c.title}</span>
                    </Link>
                  </span>
                  <span className="b-type">
                    <TypeMark type={c.type} />
                  </span>
                  <span className="b-risk">
                    <RiskMark band={a.risk.band} />
                  </span>
                  <span className="b-sites">{sitesLabel(c)}</span>
                  <span className={`b-status status-${s.tone}`}>{s.text}</span>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="board-summary" aria-label="Summary">
        <Link to="/changes?status=awaiting_approval" className="tally">
          <span className="tally-n">{waiting.length}</span>
          <span className="tally-l">awaiting approval</span>
        </Link>
        <Link to="/changes?status=blocked" className={`tally${blocked.length ? ' tally-alert' : ''}`}>
          <span className="tally-n">{blocked.length}</span>
          <span className="tally-l">blocked by a conflict</span>
        </Link>
        <Link to="/changes?review=open" className={`tally${reviews.length ? ' tally-alert' : ''}`}>
          <span className="tally-n">{reviews.length}</span>
          <span className="tally-l">review{reviews.length === 1 ? '' : 's'} open</span>
        </Link>
        <Link to="/changes?status=draft" className="tally">
          <span className="tally-n">{drafts.length}</span>
          <span className="tally-l">draft{drafts.length === 1 ? '' : 's'}</span>
        </Link>
      </section>

      <div className="board-lower">
        <section className="panel" aria-labelledby="arrivals-title">
          <h2 id="arrivals-title">Arrivals, last ten days</h2>
          {arrivals.length === 0 ? (
            <p className="muted">Nothing finished in the last ten days.</p>
          ) : (
            <ul className="arrivals">
              {arrivals.map((c) => {
                const s = statusLine(c, assessmentOf(c));
                return (
                  <li key={c.id}>
                    <span className="arr-time">
                      {formatDay(c.implementation!.end)} {formatClock(c.implementation!.end)}
                    </span>
                    <Link to={`/changes/${c.id}`}>
                      <span className="mono">{c.id}</span> {c.title}
                    </Link>
                    <span className={`status status-${s.tone}`}>{s.text}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="panel" aria-labelledby="reviews-title">
          <h2 id="reviews-title">Post-implementation reviews</h2>
          {reviews.length === 0 ? (
            <p className="muted">No reviews outstanding.</p>
          ) : (
            <ul className="arrivals">
              {reviews.map(({ c, st }) => (
                <li key={c.id}>
                  <span className="arr-time">Due {formatDateKey(reviewDueDate(c.implementation!.end))}</span>
                  <Link to={`/changes/${c.id}#review`}>
                    <span className="mono">{c.id}</span> {c.title}
                  </Link>
                  <span className={`status ${st === 'open' ? 'status-waiting' : 'status-blocked'}`}>
                    {REVIEW_LABEL[st]}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel" aria-labelledby="blackouts-title">
          <h2 id="blackouts-title">Blackouts, next four weeks</h2>
          <ul className="blackout-list">
            {nextBlackouts.map((b) => (
              <li key={b.id} className={`bk bk-${b.kind}`}>
                <strong>{b.name}</strong>
                <span>{describeSpan(b)}</span>
              </li>
            ))}
          </ul>
          <p className="muted small">
            <Link to="/policy#blackouts">How blackouts are set</Link>
          </p>
        </section>
      </div>

      {drafts.length > 0 ? (
        <section className="panel" aria-labelledby="drafts-title">
          <h2 id="drafts-title">Drafts not yet submitted</h2>
          <ul className="arrivals">
            {drafts.map((c) => (
              <li key={c.id}>
                <span className="arr-time">{formatDay(c.window.start)}</span>
                <Link to={`/changes/${c.id}`}>
                  <span className="mono">{c.id}</span> {c.title}
                </Link>
                <span className="status status-muted">Draft</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
