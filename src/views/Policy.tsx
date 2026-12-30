import { useNavigate } from 'react-router-dom';
import { BLACKOUT_RULES, holidaysIn } from '../domain/calendar';
import { nameOf, SITES, SYSTEMS, systemById, type SystemId } from '../domain/org';
import { CATALOGUE, MIN_DISTINCT_APPROVERS, ROLE_LABEL, TYPE_LABEL, TYPE_RULES } from '../domain/policy';
import { BAND_LABEL, BAND_THRESHOLDS, FLOOR_RULES, MAX_SCORE, QUESTIONS } from '../domain/risk';
import { REVIEW_BUSINESS_DAYS } from '../domain/review';
import { formatDateKey, formatDuration, MINUTE } from '../domain/time';
import type { ChangeType } from '../domain/types';
import { TypeMark } from '../components/ui';

const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function depth(id: SystemId): number {
  const s = systemById(id);
  return s.dependsOn.length === 0 ? 0 : 1 + Math.max(...s.dependsOn.map(depth));
}

function DependencyMap() {
  const navigate = useNavigate();
  const layers = new Map<number, SystemId[]>();
  for (const s of SYSTEMS) {
    const d = depth(s.id);
    layers.set(d, [...(layers.get(d) ?? []), s.id]);
  }
  const cols = Math.max(...layers.keys()) + 1;
  const BW = 150;
  const BH = 40;
  const GX = 64;
  const GY = 22;
  const rows = Math.max(...[...layers.values()].map((l) => l.length));
  const W = cols * BW + (cols - 1) * GX + 20;
  const H = rows * BH + (rows - 1) * GY + 20;
  const pos = new Map<SystemId, { x: number; y: number }>();
  for (const [d, ids] of layers) {
    const offset = ((rows - ids.length) * (BH + GY)) / 2;
    ids.forEach((id, i) => pos.set(id, { x: 10 + d * (BW + GX), y: 10 + offset + i * (BH + GY) }));
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="depmap" role="img" aria-labelledby="dm-t dm-d">
      <title id="dm-t">System dependency map</title>
      <desc id="dm-d">
        {SYSTEMS.filter((s) => s.dependsOn.length)
          .map((s) => `${s.name} depends on ${s.dependsOn.map((d) => systemById(d).name).join(' and ')}`)
          .join('. ')}
        .
      </desc>
      <defs>
        <marker
          id="arrow"
          viewBox="0 0 8 8"
          refX="7"
          refY="4"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M0,0 L8,4 L0,8 z" className="dm-arrow" />
        </marker>
      </defs>
      {SYSTEMS.flatMap((s) =>
        s.dependsOn.map((d) => {
          const a = pos.get(s.id)!;
          const b = pos.get(d)!;
          const x1 = a.x;
          const y1 = a.y + BH / 2;
          const x2 = b.x + BW;
          const y2 = b.y + BH / 2;
          const mx = (x1 + x2) / 2;
          return (
            <path
              key={`${s.id}-${d}`}
              d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`}
              className="dm-edge"
              markerEnd="url(#arrow)"
            />
          );
        }),
      )}
      {SYSTEMS.map((s) => {
        const p = pos.get(s.id)!;
        return (
          <a
            key={s.id}
            href={`/changes?system=${s.id}`}
            onClick={(e) => {
              e.preventDefault();
              navigate(`/changes?system=${s.id}`);
            }}
          >
            <rect
              x={p.x}
              y={p.y}
              width={BW}
              height={BH}
              className={`dm-node${s.clinical ? ' dm-clinical' : ''}`}
            />
            <text x={p.x + 10} y={p.y + 17} className="dm-name">
              {s.short}
            </text>
            <text x={p.x + 10} y={p.y + 32} className="dm-owner">
              {nameOf(s.owner)}
            </text>
            <title>{`${s.name}: ${s.description}`}</title>
          </a>
        );
      })}
    </svg>
  );
}

export default function Policy() {
  const holidays = [...holidaysIn(2026), ...holidaysIn(2027)].filter(
    (h) => h.date >= '2026-04-01' && h.date <= '2027-06-30',
  );
  return (
    <section className="page policy">
      <header className="page-head">
        <h1>Change policy</h1>
        <p className="lede">
          The rules the board applies, written out so a reviewer can check them. Every number here is the same
          constant the code uses.
        </p>
        <nav className="toc" aria-label="On this page">
          <a href="#types">Change types</a>
          <a href="#risk">Risk scoring</a>
          <a href="#approvals">Approvals</a>
          <a href="#catalogue">Standard catalogue</a>
          <a href="#blackouts">Blackouts</a>
          <a href="#hours">Opening hours</a>
          <a href="#dependencies">Dependencies</a>
        </nav>
      </header>

      <section id="types" className="block" aria-labelledby="types-h">
        <h2 id="types-h">Change types</h2>
        <div className="table-wrap">
          <table className="timetable">
            <thead>
              <tr>
                <th scope="col">Type</th>
                <th scope="col">When</th>
                <th scope="col">Who approves</th>
                <th scope="col">Review afterwards</th>
              </tr>
            </thead>
            <tbody>
              {(Object.keys(TYPE_RULES) as ChangeType[]).map((t) => (
                <tr key={t}>
                  <th scope="row" className="nowrap">
                    <TypeMark type={t} /> {TYPE_LABEL[t]}
                  </th>
                  <td>{TYPE_RULES[t].summary}</td>
                  <td>{TYPE_RULES[t].approvals}</td>
                  <td>{TYPE_RULES[t].review}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted">
          Normal changes need 3 business days of notice, 5 when high risk; later submissions are flagged as
          late for the CAB to accept or move. Post-implementation reviews are due within{' '}
          {REVIEW_BUSINESS_DAYS} business days of the work finishing, counted on the Eastern calendar and
          skipping company holidays.
        </p>
      </section>

      <section id="risk" className="block" aria-labelledby="risk-h">
        <h2 id="risk-h">Risk scoring</h2>
        <p>
          Nine questions, {MAX_SCORE} points at most. Under {BAND_THRESHOLDS.medium} is{' '}
          {BAND_LABEL.low.toLowerCase()}, {BAND_THRESHOLDS.medium} to {BAND_THRESHOLDS.high - 1} is{' '}
          {BAND_LABEL.medium.toLowerCase()}, {BAND_THRESHOLDS.high} or more is {BAND_LABEL.high.toLowerCase()}
          . Two answers are worked out from the change, not asked.
        </p>
        <div className="weights">
          {QUESTIONS.map((q) => (
            <div key={q.id} className="weight">
              <h3>
                {q.text}
                {q.derived ? (
                  <span className="t-sub">Worked out from the sites, systems and window</span>
                ) : null}
              </h3>
              <ul>
                {q.options.map((o) => (
                  <li key={o.value}>
                    <span>{o.label}</span>
                    <span className="pts">{o.points}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <h3>Floor rules</h3>
        <ul className="rules">
          {FLOOR_RULES.map((f) => (
            <li key={f.id}>{f.text}</li>
          ))}
        </ul>
      </section>

      <section id="approvals" className="block" aria-labelledby="ap-h">
        <h2 id="ap-h">Approvals and separation of duties</h2>
        <div className="table-wrap">
          <table className="timetable compact">
            <thead>
              <tr>
                <th scope="col">Role</th>
                <th scope="col">Normal (CAB)</th>
                <th scope="col">Emergency (ECAB)</th>
                <th scope="col">Who</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">{ROLE_LABEL.change_manager}</th>
                <td>Always</td>
                <td>Always</td>
                <td>Renata Okoye; Graham Whitcombe as delegate when she is doing or requesting the work</td>
              </tr>
              <tr>
                <th scope="row">{ROLE_LABEL.technical_reviewer}</th>
                <td>Always</td>
                <td>Only when one person holds every other role</td>
                <td>Anyone in IT except the implementer</td>
              </tr>
              <tr>
                <th scope="row">{ROLE_LABEL.system_owner}</th>
                <td>Each owner of a system touched</td>
                <td>Each owner of a system touched</td>
                <td>See the dependency map; the COO signs if the owner is the implementer</td>
              </tr>
              <tr>
                <th scope="row">{ROLE_LABEL.clinical_ops}</th>
                <td>Clinical systems, or any clinical downtime</td>
                <td>No</td>
                <td>Leilani Brooks</td>
              </tr>
              <tr>
                <th scope="row">{ROLE_LABEL.security_privacy}</th>
                <td>Security controls or patient data</td>
                <td>Security controls or patient data</td>
                <td>Sun-hee Park</td>
              </tr>
              <tr>
                <th scope="row">{ROLE_LABEL.executive}</th>
                <td>High risk</td>
                <td>No</td>
                <td>Graham Whitcombe</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="muted">
          Nobody approves a change they are implementing. At least {MIN_DISTINCT_APPROVERS} different people
          must sign every normal or emergency change. Moving an approved change's window clears its approvals.
          A change with a blocker cannot be scheduled until the window moves.
        </p>
      </section>

      <section id="catalogue" className="block" aria-labelledby="cat-h">
        <h2 id="cat-h">Standard change catalogue</h2>
        <p className="muted">
          Pre-approved by the CAB. A request that breaks any limit is refused as a standard change and must be
          raised as a normal one.
        </p>
        <div className="table-wrap">
          <table className="timetable compact">
            <thead>
              <tr>
                <th scope="col">Template</th>
                <th scope="col">System</th>
                <th scope="col" className="num">
                  Longest
                </th>
                <th scope="col" className="num">
                  Sites
                </th>
                <th scope="col">In opening hours</th>
                <th scope="col">Backout</th>
              </tr>
            </thead>
            <tbody>
              {CATALOGUE.map((t) => (
                <tr key={t.id}>
                  <td>
                    <span className="mono">{t.id}</span> {t.title}
                  </td>
                  <td>{t.systems.map((s) => systemById(s).short).join(', ')}</td>
                  <td className="num">{formatDuration(t.maxMinutes * MINUTE)}</td>
                  <td className="num">{t.maxSites === 1 ? 'One' : 'Any'}</td>
                  <td>{t.openingHoursAllowed ? 'Allowed' : 'No'}</td>
                  <td>{t.backoutPlan}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="blackouts" className="block" aria-labelledby="bk-h">
        <h2 id="bk-h">Blackouts</h2>
        <p className="muted">
          A blackout freezes its systems and everything they depend on. Normal and standard changes are
          blocked; an emergency change gets a warning and goes ahead with ECAB approval.
        </p>
        <div className="table-wrap">
          <table className="timetable compact">
            <thead>
              <tr>
                <th scope="col">Blackout</th>
                <th scope="col">When (Eastern)</th>
                <th scope="col">Frozen systems</th>
                <th scope="col">Why</th>
              </tr>
            </thead>
            <tbody>
              {BLACKOUT_RULES.map((b) => (
                <tr key={b.kind}>
                  <th scope="row">{b.name}</th>
                  <td>{b.when}</td>
                  <td>
                    {b.systems.length === SYSTEMS.length
                      ? 'All systems'
                      : b.systems.map((s) => systemById(s).short).join(', ')}
                  </td>
                  <td>{b.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3>Observed company holidays</h3>
        <ul className="holidays">
          {holidays.map((h) => (
            <li key={h.date}>
              <span>{formatDateKey(h.date)}</span> {h.name}
            </li>
          ))}
        </ul>
      </section>

      <section id="hours" className="block" aria-labelledby="hours-h">
        <h2 id="hours-h">Opening hours</h2>
        <p className="muted">
          Work on a system staff use directly (EHR, Wi-Fi, phones, printers, Microsoft 365, firewalls,
          billing) is flagged when it overlaps the opening hours of a site it affects. Hours are read on each
          site's own clock; all sites are on Eastern time and closed on company holidays.
        </p>
        <div className="table-wrap">
          <table className="timetable compact">
            <thead>
              <tr>
                <th scope="col">Site</th>
                <th scope="col">Hours</th>
              </tr>
            </thead>
            <tbody>
              {SITES.map((s) => (
                <tr key={s.id}>
                  <th scope="row">
                    {s.name}
                    {s.state ? `, ${s.state}` : ''}
                  </th>
                  <td>
                    {[...new Set(s.hours.map((h) => `${hm(h.open)} to ${hm(h.close)}`))]
                      .map((span) => {
                        const ds = s.hours
                          .filter((h) => `${hm(h.open)} to ${hm(h.close)}` === span)
                          .map((h) => h.weekday);
                        const label = ds.length === 5 ? 'Mon to Fri' : ds.map((d) => DAYS[d]).join(', ');
                        return `${label} ${span}`;
                      })
                      .join('; ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section id="dependencies" className="block" aria-labelledby="dep-h">
        <h2 id="dep-h">Dependencies</h2>
        <p className="muted">
          Arrows point from a system to what it needs. Two changes in overlapping windows on connected systems
          raise a warning that names the chain. Clinical systems have a heavy border. Select a system to see
          its changes.
        </p>
        <div className="tt-scroll">
          <DependencyMap />
        </div>
      </section>
    </section>
  );
}
