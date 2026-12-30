import { useSearchParams } from 'react-router-dom';
import { toCsv } from '../domain/csv';
import { computeEvidence, CONTROLS } from '../domain/evidence';
import { computeMetrics, percent, type MonthRow } from '../domain/metrics';
import { systemById } from '../domain/org';
import { HISTORY_FROM, HISTORY_TO } from '../domain/seed';
import { monthName } from '../domain/time';
import { download, stamp } from '../lib/download';
import { useStore } from '../state/store';

const PERIODS: { id: string; label: string; from: string; to: string }[] = [
  { id: 'all', label: 'April to December 2026', from: HISTORY_FROM, to: HISTORY_TO },
  { id: 'q4', label: 'Q4 2026', from: '2026-10', to: '2026-12' },
  { id: 'q3', label: 'Q3 2026', from: '2026-07', to: '2026-09' },
  { id: 'q2', label: 'Q2 2026 (from April)', from: '2026-04', to: '2026-06' },
];

const monthLabel = (m: string) => monthName(Number(m.slice(5)));
const days = (d: number | undefined) => (d === undefined ? 'n/a' : `${d.toFixed(1)} days`);

function OutcomeChart({ months }: { months: MonthRow[] }) {
  const W = 720;
  const H = 260;
  const pad = { l: 36, r: 12, t: 14, b: 30 };
  const max = Math.max(5, ...months.map((m) => m.implemented));
  const top = Math.ceil(max / 5) * 5;
  const bw = (W - pad.l - pad.r) / months.length;
  const y = (v: number) => pad.t + (1 - v / top) * (H - pad.t - pad.b);
  const ticks = Array.from({ length: top / 5 + 1 }, (_, i) => i * 5);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-labelledby="oc-t oc-d">
      <title id="oc-t">Changes implemented each month, by outcome</title>
      <desc id="oc-d">
        {months
          .map(
            (m) =>
              `${monthLabel(m.month)}: ${m.successful} successful, ${m.issues} with issues, ${m.failed} failed`,
          )
          .join('. ')}
      </desc>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="ch-grid" />
          <text x={pad.l - 6} y={y(t) + 4} className="ch-tick" textAnchor="end">
            {t}
          </text>
        </g>
      ))}
      {months.map((m, i) => {
        const x = pad.l + i * bw + bw * 0.18;
        const w = bw * 0.64;
        const s = y(0) - y(m.successful);
        const is = y(0) - y(m.issues);
        const f = y(0) - y(m.failed);
        return (
          <g key={m.month}>
            <rect x={x} y={y(m.successful)} width={w} height={s} className="ch-ok" />
            <rect x={x} y={y(m.successful + m.issues)} width={w} height={is} className="ch-issues" />
            <rect x={x} y={y(m.implemented)} width={w} height={f} className="ch-failed" />
            {m.implemented > 0 ? (
              <text x={x + w / 2} y={y(m.implemented) - 4} className="ch-val" textAnchor="middle">
                {m.implemented}
              </text>
            ) : null}
            <text x={x + w / 2} y={H - 10} className="ch-tick" textAnchor="middle">
              {monthLabel(m.month)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function RateChart({ months }: { months: MonthRow[] }) {
  const W = 720;
  const H = 220;
  const pad = { l: 40, r: 12, t: 14, b: 30 };
  const top = Math.max(
    0.2,
    Math.ceil(Math.max(...months.map((m) => Math.max(m.failedRate, m.emergencyRate))) * 10) / 10,
  );
  const step = (W - pad.l - pad.r) / months.length;
  const x = (i: number) => pad.l + step * i + step / 2;
  const y = (v: number) => pad.t + (1 - v / top) * (H - pad.t - pad.b);
  const line = (k: 'failedRate' | 'emergencyRate') =>
    months.map((m, i) => `${i ? 'L' : 'M'}${x(i)},${y(m[k])}`).join(' ');
  const ticks = Array.from({ length: Math.round(top / 0.05) + 1 }, (_, i) => i * 0.05);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-labelledby="rc-t rc-d">
      <title id="rc-t">Failed change rate and emergency change rate by month</title>
      <desc id="rc-d">
        {months
          .map(
            (m) =>
              `${monthLabel(m.month)}: failed ${percent(m.failedRate)}, emergency ${percent(m.emergencyRate)}`,
          )
          .join('. ')}
      </desc>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="ch-grid" />
          <text x={pad.l - 6} y={y(t) + 4} className="ch-tick" textAnchor="end">
            {Math.round(t * 100)}%
          </text>
        </g>
      ))}
      <path d={line('emergencyRate')} className="ch-line-em" />
      <path d={line('failedRate')} className="ch-line-fail" />
      {months.map((m, i) => (
        <g key={m.month}>
          <rect x={x(i) - 4} y={y(m.emergencyRate) - 4} width={8} height={8} className="ch-dot-em" />
          <circle cx={x(i)} cy={y(m.failedRate)} r={4.5} className="ch-dot-fail" />
          <text x={x(i)} y={H - 10} className="ch-tick" textAnchor="middle">
            {monthLabel(m.month)}
          </text>
        </g>
      ))}
    </svg>
  );
}

export default function Metrics() {
  const { changes, now } = useStore();
  const [params, setParams] = useSearchParams();
  const period =
    PERIODS.find((p) => p.id === params.get('period')) ?? (PERIODS[0] as (typeof PERIODS)[number]);
  const m = computeMetrics(changes, { from: period.from, to: period.to, now });
  const ev = computeEvidence(changes, period.from, period.to, now);

  const exportCsv = () =>
    download(
      `cedarline-change-metrics-${period.id}-${stamp(now)}.csv`,
      toCsv(
        [
          'month',
          'implemented',
          'successful',
          'issues',
          'failed',
          'rolled_back',
          'emergency',
          'success_rate',
          'failed_rate',
          'emergency_rate',
          'mean_lead_days',
        ],
        m.months.map((r) => [
          r.month,
          r.implemented,
          r.successful,
          r.issues,
          r.failed,
          r.rolledBack,
          r.emergency,
          r.successRate.toFixed(3),
          r.failedRate.toFixed(3),
          r.emergencyRate.toFixed(3),
          r.meanLeadDays?.toFixed(2) ?? '',
        ]),
      ),
    );
  const exportJson = () =>
    download(
      `cedarline-change-evidence-${period.id}-${stamp(now)}.json`,
      JSON.stringify({ period, generatedAt: new Date(now).toISOString(), metrics: m, evidence: ev }, null, 2),
      'application/json',
    );

  return (
    <section className="page metrics">
      <header className="page-head">
        <h1>Change metrics</h1>
        <p className="lede">
          How changes turned out, {period.label}. Only implemented changes count towards rates; months follow
          the Eastern calendar date the work finished.
        </p>
      </header>

      <div className="toolbar">
        <label className="inline">
          <span>Period</span>
          <select
            value={period.id}
            onChange={(e) => setParams(e.target.value === 'all' ? {} : { period: e.target.value })}
          >
            {PERIODS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <div className="toolbar-actions">
          <button type="button" className="btn small ghost" onClick={exportCsv}>
            Monthly CSV
          </button>
          <button type="button" className="btn small ghost" onClick={exportJson}>
            Evidence JSON
          </button>
          <button type="button" className="btn small" onClick={() => window.print()}>
            Print evidence pack
          </button>
        </div>
      </div>

      <dl className="kpis">
        <div>
          <dt>Change success rate</dt>
          <dd>{percent(m.successRate)}</dd>
          <p>
            {m.successful} of {m.implemented} went in cleanly; {m.issues} more finished with issues.
          </p>
        </div>
        <div className="kpi-alert">
          <dt>Failed change rate</dt>
          <dd>{percent(m.failedRate)}</dd>
          <p>
            {m.failed} failed, {m.rolledBack} rolled back.
          </p>
        </div>
        <div>
          <dt>Emergency change rate</dt>
          <dd>{percent(m.emergencyRate)}</dd>
          <p>{m.emergency} emergency changes, each tied to an incident.</p>
        </div>
        <div>
          <dt>Mean lead time</dt>
          <dd>{days(m.meanLeadDays)}</dd>
          <p>Submission to window, standard and normal. Median {days(m.medianLeadDays)}.</p>
        </div>
        <div>
          <dt>Reviews on time</dt>
          <dd>{m.reviews.required ? percent(m.reviews.onTime / m.reviews.required, 0) : 'n/a'}</dd>
          <p>
            {m.reviews.onTime} on time, {m.reviews.late} late, {m.reviews.open + m.reviews.overdue} open, of{' '}
            {m.reviews.required}.
          </p>
        </div>
      </dl>

      <div className="charts">
        <figure className="block">
          <figcaption>
            <h2>Changes by outcome</h2>
            <span className="legend">
              <span className="lg lg-ok">Successful</span>
              <span className="lg lg-issues">With issues</span>
              <span className="lg lg-failed">Failed</span>
            </span>
          </figcaption>
          <OutcomeChart months={m.months} />
        </figure>
        <figure className="block">
          <figcaption>
            <h2>Failed and emergency rates</h2>
            <span className="legend">
              <span className="lg lg-line-fail">Failed change rate</span>
              <span className="lg lg-line-em">Emergency change rate</span>
            </span>
          </figcaption>
          <RateChart months={m.months} />
        </figure>
      </div>

      <section className="block" aria-labelledby="monthly-h">
        <h2 id="monthly-h">Month by month</h2>
        <div className="table-wrap">
          <table className="timetable compact">
            <thead>
              <tr>
                <th scope="col">Month</th>
                <th scope="col" className="num">
                  Implemented
                </th>
                <th scope="col" className="num">
                  Failed
                </th>
                <th scope="col" className="num">
                  Emergency
                </th>
                <th scope="col" className="num">
                  Success rate
                </th>
                <th scope="col" className="num">
                  Failed rate
                </th>
                <th scope="col" className="num">
                  Mean lead time
                </th>
              </tr>
            </thead>
            <tbody>
              {m.months.map((r) => (
                <tr key={r.month}>
                  <th scope="row">
                    {monthName(Number(r.month.slice(5)), true)} {r.month.slice(0, 4)}
                  </th>
                  <td className="num">{r.implemented}</td>
                  <td className="num">{r.failed}</td>
                  <td className="num">{r.emergency}</td>
                  <td className="num">{percent(r.successRate)}</td>
                  <td className="num">{percent(r.failedRate)}</td>
                  <td className="num">{days(r.meanLeadDays)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="block" aria-labelledby="sys-h">
        <h2 id="sys-h">Changes per system</h2>
        <ul className="sysbars">
          {m.systems.map((s) => {
            const max = Math.max(1, ...m.systems.map((x) => x.implemented));
            return (
              <li key={s.system}>
                <span className="sb-name">{systemById(s.system).name}</span>
                <svg viewBox="0 0 100 10" preserveAspectRatio="none" className="sb-bar" aria-hidden="true">
                  <rect x={0} y={0} width={(s.implemented / max) * 100} height={10} className="ch-ok" />
                  <rect
                    x={((s.implemented - s.failed) / max) * 100}
                    y={0}
                    width={(s.failed / max) * 100}
                    height={10}
                    className="ch-failed"
                  />
                </svg>
                <span className="sb-n">
                  {s.implemented}
                  {s.failed ? <span className="sb-f"> {s.failed} failed</span> : null}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="muted small">
          A change that touches two systems counts once for each. By type: {m.byType.standard} standard,{' '}
          {m.byType.normal} normal, {m.byType.emergency} emergency. Also {m.rejected} rejected and{' '}
          {m.cancelled} cancelled before implementation.
        </p>
      </section>

      <section className="block" aria-labelledby="ctl-h" id="controls">
        <h2 id="ctl-h">Control mapping and evidence</h2>
        <p className="muted">
          What an auditor tests for change management, and the evidence this register produces for{' '}
          {period.label}. A practical reading of the controls, not legal advice.
        </p>
        <div className="table-wrap">
          <table className="timetable">
            <thead>
              <tr>
                <th scope="col">Framework</th>
                <th scope="col">Control</th>
                <th scope="col">What it asks</th>
                <th scope="col">Evidence here</th>
              </tr>
            </thead>
            <tbody>
              {CONTROLS.map((c) => (
                <tr key={c.control}>
                  <td>{c.framework}</td>
                  <td>
                    <strong>{c.control}</strong>
                  </td>
                  <td>{c.asks}</td>
                  <td>{c.evidence(ev)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  );
}
