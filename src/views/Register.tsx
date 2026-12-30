import { Link, useSearchParams } from 'react-router-dom';
import { toCsv } from '../domain/csv';
import { nameOf, SYSTEMS, systemById, type SystemId } from '../domain/org';
import { TYPE_LABEL } from '../domain/policy';
import { reviewStatus, REVIEW_LABEL } from '../domain/review';
import { formatClock, formatDay, formatDateTime, zonedParts } from '../domain/time';
import type { Change, ChangeType } from '../domain/types';
import { RiskMark, statusLine, SystemNames, TypeMark } from '../components/ui';
import { download, stamp } from '../lib/download';
import { sitesLabel } from '../lib/labels';
import { useStore } from '../state/store';

const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'Any status' },
  { value: 'upcoming', label: 'Not yet done' },
  { value: 'blocked', label: 'Blocked by a conflict' },
  { value: 'awaiting_approval', label: 'Awaiting approval' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'draft', label: 'Draft' },
  { value: 'completed', label: 'Completed' },
  { value: 'failed', label: 'Failed' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'cancelled', label: 'Cancelled' },
];

export function Register() {
  const { changes, assessmentOf, now } = useStore();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const status = params.get('status') ?? '';
  const type = params.get('type') ?? '';
  const system = params.get('system') ?? '';
  const review = params.get('review') ?? '';

  // Build from the address bar, not this render's copy, so quick successive edits do not undo each other.
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const needle = q.trim().toLowerCase();
  const rows = changes
    .filter((c) => {
      if (
        needle &&
        !`${c.id} ${c.title} ${c.description} ${c.incident ?? ''} ${nameOf(c.requester)} ${nameOf(c.implementer)}`
          .toLowerCase()
          .includes(needle)
      )
        return false;
      if (type && c.type !== type) return false;
      if (system && !c.systems.includes(system as SystemId)) return false;
      if (status === 'blocked') {
        if (!['awaiting_approval', 'scheduled'].includes(c.status) || assessmentOf(c).blockers.length === 0)
          return false;
      } else if (status === 'upcoming') {
        if (!['draft', 'awaiting_approval', 'scheduled', 'in_progress'].includes(c.status)) return false;
      } else if (status === 'failed') {
        if (c.implementation?.outcome !== 'failed') return false;
      } else if (status && c.status !== status) return false;
      if (review === 'open') {
        const st = reviewStatus(c, assessmentOf(c).risk.band, now);
        if (!['open', 'due_today', 'overdue'].includes(st)) return false;
      } else if (review === 'required') {
        const st = reviewStatus(c, assessmentOf(c).risk.band, now);
        if (st === 'not_required') return false;
      }
      return true;
    })
    .sort((a, b) => b.window.start - a.window.start);

  const exportCsv = () => {
    const csv = toCsv(
      [
        'id',
        'title',
        'type',
        'status',
        'systems',
        'sites',
        'window_start_eastern',
        'window_end_eastern',
        'risk_band',
        'risk_score',
        'requester',
        'implementer',
        'approvals',
        'blockers',
        'warnings',
        'outcome',
        'rolled_back',
        'review',
        'incident',
      ],
      rows.map((c) => {
        const a = assessmentOf(c);
        return [
          c.id,
          c.title,
          c.type,
          c.status,
          c.systems.map((s) => systemById(s).name).join('; '),
          c.sites.join(' '),
          formatDateTime(c.window.start),
          formatDateTime(c.window.end),
          a.risk.band,
          a.risk.score,
          nameOf(c.requester),
          nameOf(c.implementer),
          c.approvals
            .filter((x) => x.decision === 'approved')
            .map((x) => `${nameOf(x.by)} (${x.role})`)
            .join('; '),
          a.blockers.map((x) => x.title).join('; '),
          a.warnings.map((x) => x.title).join('; '),
          c.implementation?.outcome ?? '',
          c.implementation?.rolledBack ?? '',
          REVIEW_LABEL[reviewStatus(c, a.risk.band, now)],
          c.incident ?? '',
        ];
      }),
    );
    download(`cedarline-changes-${stamp(now)}.csv`, csv);
  };

  return (
    <section className="page">
      <header className="page-head">
        <h1>Change register</h1>
        <p className="lede">
          Every change since April 2026 and everything planned. Filter, open a change, or export what you see
          for an auditor.
        </p>
      </header>

      <div className="filters" role="search">
        <label>
          <span>Find</span>
          <input
            type="search"
            value={q}
            onChange={(e) => set('q', e.target.value)}
            placeholder="ID, title, person or incident"
          />
        </label>
        <label>
          <span>Status</span>
          <select value={status} onChange={(e) => set('status', e.target.value)}>
            {STATUS_FILTERS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Type</span>
          <select value={type} onChange={(e) => set('type', e.target.value)}>
            <option value="">Any type</option>
            {(Object.keys(TYPE_LABEL) as ChangeType[]).map((t) => (
              <option key={t} value={t}>
                {TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>System</span>
          <select value={system} onChange={(e) => set('system', e.target.value)}>
            <option value="">Any system</option>
            {SYSTEMS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Review</span>
          <select value={review} onChange={(e) => set('review', e.target.value)}>
            <option value="">Any</option>
            <option value="required">Review required</option>
            <option value="open">Review outstanding</option>
          </select>
        </label>
      </div>

      <div className="toolbar">
        <p role="status" aria-live="polite">
          Showing {rows.length} of {changes.length} changes
        </p>
        <div className="toolbar-actions">
          {params.toString() ? (
            <button
              type="button"
              className="btn ghost small"
              onClick={() => setParams({}, { replace: true })}
            >
              Clear filters
            </button>
          ) : null}
          <button type="button" className="btn small" onClick={exportCsv} disabled={rows.length === 0}>
            Export CSV
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="empty">
          <p>No change matches these filters.</p>
          <button type="button" className="btn ghost" onClick={() => setParams({}, { replace: true })}>
            Clear filters
          </button>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="timetable">
            <thead>
              <tr>
                <th scope="col">Change</th>
                <th scope="col">Window (Eastern)</th>
                <th scope="col">Title</th>
                <th scope="col">Systems</th>
                <th scope="col">Type</th>
                <th scope="col">Risk</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c: Change) => {
                const a = assessmentOf(c);
                const s = statusLine(c, a);
                return (
                  <tr key={c.id}>
                    <td className="mono">{c.id}</td>
                    <td className="nowrap">
                      {formatDay(c.window.start)} {zonedParts(c.window.start).year}
                      <span className="t-time">{formatClock(c.window.start)}</span>
                    </td>
                    <td>
                      <Link to={`/changes/${c.id}`}>{c.title}</Link>
                      <span className="t-sub">{sitesLabel(c)}</span>
                    </td>
                    <td>
                      <SystemNames systems={c.systems} short />
                    </td>
                    <td>
                      <TypeMark type={c.type} />
                    </td>
                    <td>
                      <RiskMark band={a.risk.band} />
                    </td>
                    <td>
                      <span className={`status status-${s.tone}`}>{s.text}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
