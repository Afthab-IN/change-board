import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { blackoutCovers, holidayOn, type Blackout } from '../domain/calendar';
import { occupiesWindow } from '../domain/conflicts';
import { SYSTEMS } from '../domain/org';
import {
  addDays,
  dateKeyOf,
  daysInMonth,
  formatClock,
  formatDateKey,
  makeDateKey,
  monthName,
  parseDateKey,
  startOfLocalDay,
  weekdayOf,
  overlaps,
  type DateKey,
} from '../domain/time';
import type { Change } from '../domain/types';
import { statusLine } from '../components/ui';
import { useStore } from '../state/store';

const KIND_SHORT: Record<Blackout['kind'], string> = {
  billing_close: 'Billing close',
  payroll_run: 'Payroll run',
  flu_saturday: 'Flu clinic',
  holiday: 'Holiday',
};

function shiftMonth(month: string, by: number): string {
  let [y, m] = month.split('-').map(Number) as [number, number];
  m += by;
  while (m > 12) {
    m -= 12;
    y++;
  }
  while (m < 1) {
    m += 12;
    y--;
  }
  return `${y}-${String(m).padStart(2, '0')}`;
}

function MonthGrid({ month }: { month: string }) {
  const { changes, blackouts, assessmentOf, now } = useStore();
  const [y, m] = month.split('-').map(Number) as [number, number];
  const first = makeDateKey(y, m, 1);
  const lead = (weekdayOf(first) + 6) % 7; // Monday first
  const gridStart = addDays(first, -lead);
  const total = Math.ceil((lead + daysInMonth(y, m)) / 7) * 7;
  const days: DateKey[] = Array.from({ length: total }, (_, i) => addDays(gridStart, i));
  const today = dateKeyOf(now);
  const shown = changes.filter((c) => c.status !== 'cancelled' && c.status !== 'rejected');

  return (
    <div className="month" role="grid" aria-label={`${monthName(m, true)} ${y}`}>
      <div className="month-head" role="row">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
          <span key={d} role="columnheader">
            {d}
          </span>
        ))}
      </div>
      {Array.from({ length: total / 7 }, (_, w) => (
        <div className="month-week" role="row" key={w}>
          {days.slice(w * 7, w * 7 + 7).map((d) => {
            const dayStart = startOfLocalDay(d);
            const span = { start: dayStart, end: startOfLocalDay(addDays(d, 1)) };
            const marks = blackouts.filter((b) => overlaps(b, span));
            const mine = shown
              .filter((c) => dateKeyOf(c.window.start) === d)
              .sort((a, b) => a.window.start - b.window.start);
            const inMonth = parseDateKey(d).month === m;
            return (
              <div
                key={d}
                role="gridcell"
                className={`day${inMonth ? '' : ' out'}${d === today ? ' today' : ''}${marks.length ? ' frozen' : ''}`}
                aria-label={formatDateKey(d)}
              >
                <p className="day-n">
                  {parseDateKey(d).day}
                  {d === today ? <span className="day-today">Today</span> : null}
                </p>
                {marks.length ? (
                  <ul className="day-marks">
                    {marks.map((b) => (
                      <li key={b.id} className={`bk-tag bk-${b.kind}`} title={`${b.name}: ${b.reason}`}>
                        {b.kind === 'holiday' ? (holidayOn(d) ?? b.name) : KIND_SHORT[b.kind]}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {mine.length ? (
                  <ul className="day-changes">
                    {mine.map((c) => {
                      const tone = statusLine(c, assessmentOf(c)).tone;
                      return (
                        <li key={c.id} className={`dc tone-${tone}`}>
                          <Link to={`/changes/${c.id}`}>
                            <span className="dc-time">{formatClock(c.window.start)}</span>{' '}
                            <span className="mono">{c.id}</span>
                            <span className="dc-title">{c.title}</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const ROW = 30;
const LABEL = 150;
const WIDTH = 1240;

function Timetable({ from }: { from: DateKey }) {
  const { changes, blackouts, assessmentOf } = useStore();
  const navigate = useNavigate();
  const days = 14;
  const t0 = startOfLocalDay(from);
  const t1 = startOfLocalDay(addDays(from, days));
  const plotW = WIDTH - LABEL;
  const x = (t: number) => LABEL + ((Math.min(Math.max(t, t0), t1) - t0) / (t1 - t0)) * plotW;
  const height = ROW * SYSTEMS.length + 34;
  const live = changes.filter((c) => occupiesWindow(c) && overlaps(c.window, { start: t0, end: t1 }));
  return (
    <figure className="timetable-fig">
      <svg viewBox={`0 0 ${WIDTH} ${height}`} role="img" aria-labelledby="tt-title tt-desc" className="tt">
        <title id="tt-title">Fourteen-day timetable by system</title>
        <desc id="tt-desc">
          One row per system. Black bars are change windows; hatched areas are blackouts covering that system.
        </desc>
        <defs>
          <pattern
            id="hatch"
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="6" height="6" className="tt-hatch-bg" />
            <line x1="0" y1="0" x2="0" y2="6" className="tt-hatch" />
          </pattern>
        </defs>
        {Array.from({ length: days }, (_, i) => {
          const d = addDays(from, i);
          const xs = x(startOfLocalDay(d));
          const wd = weekdayOf(d);
          return (
            <g key={d}>
              <rect
                x={xs}
                y={0}
                width={plotW / days}
                height={height}
                className={wd === 0 || wd === 6 ? 'tt-weekend' : 'tt-day'}
              />
              <line x1={xs} x2={xs} y1={0} y2={height} className="tt-grid" />
              <text x={xs + 4} y={14} className="tt-dayname">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][wd]}
              </text>
              <text x={xs + 4} y={27} className="tt-daynum">
                {parseDateKey(d).day} {monthName(parseDateKey(d).month)}
              </text>
            </g>
          );
        })}
        {SYSTEMS.map((s, row) => {
          const y = 34 + row * ROW;
          return (
            <g key={s.id}>
              <line x1={0} x2={WIDTH} y1={y} y2={y} className="tt-rule" />
              <text x={6} y={y + 19} className="tt-label">
                {s.short}
              </text>
              {blackouts
                .filter((b) => overlaps(b, { start: t0, end: t1 }) && blackoutCovers(b, s.id))
                .map((b) => (
                  <rect
                    key={b.id}
                    x={x(b.start)}
                    y={y + 3}
                    width={Math.max(2, x(b.end) - x(b.start))}
                    height={ROW - 6}
                    fill="url(#hatch)"
                    className="tt-blackout"
                  >
                    <title>{`${b.name} covers ${s.name}`}</title>
                  </rect>
                ))}
              {live
                .filter((c: Change) => c.systems.includes(s.id))
                .map((c) => {
                  const tone = statusLine(c, assessmentOf(c)).tone;
                  const w = Math.max(7, x(c.window.end) - x(c.window.start));
                  return (
                    <a
                      key={c.id}
                      href={`/changes/${c.id}`}
                      onClick={(e) => {
                        e.preventDefault();
                        navigate(`/changes/${c.id}`);
                      }}
                    >
                      <rect
                        x={x(c.window.start)}
                        y={y + 7}
                        width={w}
                        height={ROW - 14}
                        className={`tt-bar tone-${tone}`}
                      />
                      <title>{`${c.id} ${c.title}, ${formatClock(c.window.start)} to ${formatClock(c.window.end)}`}</title>
                    </a>
                  );
                })}
            </g>
          );
        })}
      </svg>
      <figcaption className="legend">
        <span className="lg lg-ok">Scheduled</span>
        <span className="lg lg-waiting">Awaiting approval</span>
        <span className="lg lg-blocked">Blocked</span>
        <span className="lg lg-hatch">Blackout for that system</span>
      </figcaption>
    </figure>
  );
}

export default function Calendar() {
  const { now } = useStore();
  const [params, setParams] = useSearchParams();
  const month = params.get('month') ?? dateKeyOf(now).slice(0, 7);
  const valid = /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : dateKeyOf(now).slice(0, 7);
  const [y, m] = valid.split('-').map(Number) as [number, number];
  const from = dateKeyOf(now);

  return (
    <section className="page">
      <header className="page-head">
        <h1>Change calendar</h1>
        <p className="lede">
          Maintenance windows against the blackouts that freeze them. A firewall change is frozen during
          billing close because the billing link runs through the firewall.
        </p>
      </header>

      <section aria-labelledby="tt-h" className="block">
        <h2 id="tt-h">Next fourteen days, by system</h2>
        <div className="tt-scroll">
          <Timetable from={from} />
        </div>
      </section>

      <section aria-labelledby="month-h" className="block">
        <div className="month-bar">
          <h2 id="month-h">
            {monthName(m, true)} {y}
          </h2>
          <div className="month-nav">
            <button
              type="button"
              className="btn small ghost"
              onClick={() => setParams({ month: shiftMonth(valid, -1) })}
            >
              Previous month
            </button>
            <button type="button" className="btn small ghost" onClick={() => setParams({})}>
              This month
            </button>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => setParams({ month: shiftMonth(valid, 1) })}
            >
              Next month
            </button>
          </div>
        </div>
        <div className="month-scroll">
          <MonthGrid month={valid} />
        </div>
        <p className="muted small">Days with a blackout are shaded. All times are Eastern.</p>
      </section>
    </section>
  );
}
