import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { PEOPLE, type PersonId } from '../domain/org';
import { formatClock, formatDay, zoneAbbrev } from '../domain/time';
import { useStore } from '../state/store';
import { Flap } from './ui';

function ResetButton() {
  const { resetDemo } = useStore();
  const [armed, setArmed] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(t);
  }, [armed]);
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => setDone(false), 5000);
    return () => window.clearTimeout(t);
  }, [done]);
  return (
    <>
      <button
        type="button"
        className={`btn small ${armed ? 'danger' : 'ghost-dark'}`}
        onClick={async () => {
          if (!armed) return setArmed(true);
          setArmed(false);
          await resetDemo();
          setDone(true);
        }}
      >
        {armed ? 'Click again to reset' : 'Reset demo data'}
      </button>
      <p className="toast" role="status" aria-live="polite">
        {done ? 'Demo data reset: every change is back to the seeded calendar.' : ''}
      </p>
    </>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const { now, settings, setSetting, changes } = useStore();
  const waiting = changes.filter((c) => c.status === 'awaiting_approval').length;
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const first = useRef(true);

  // Move focus to the page heading after client-side navigation, for screen reader and keyboard users.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
    const h1 = mainRef.current?.querySelector('h1');
    if (h1 instanceof HTMLElement) {
      h1.tabIndex = -1;
      h1.focus({ preventScroll: true });
    }
  }, [pathname]);

  return (
    <div className="shell">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="top">
        <div className="top-inner">
          <Link to="/" className="brand" aria-label="Change Advisory Board, departures">
            <span className="brand-mark" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            <span className="brand-text">
              <span className="brand-name">Change Advisory Board</span>
              <span className="brand-org">Cedarline Health IT</span>
            </span>
          </Link>
          <nav aria-label="Main" className="nav">
            <NavLink to="/" end>
              Departures
            </NavLink>
            <NavLink to="/changes">
              Register
              {waiting > 0 ? (
                <span className="nav-count" aria-label={`${waiting} awaiting approval`}>
                  {waiting}
                </span>
              ) : null}
            </NavLink>
            <NavLink to="/calendar">Calendar</NavLink>
            <NavLink to="/metrics">Metrics</NavLink>
            <NavLink to="/policy">Policy</NavLink>
          </nav>
          <div className="clock" title="The demo runs on a fixed clock so the data always lines up.">
            <span className="clock-label">
              Demo clock
              <span className="clock-day">{formatDay(now)}</span>
            </span>
            <Flap
              text={formatClock(now)}
              size="md"
              label={`${formatDay(now)}, ${formatClock(now)} ${zoneAbbrev(now)}`}
            />
            <span className="clock-zone">{zoneAbbrev(now)}</span>
          </div>
        </div>
        <div className="top-tools">
          <label className="acting">
            <span>Acting as</span>
            <select
              value={settings.actingAs}
              onChange={(e) => setSetting('actingAs', e.target.value as PersonId)}
            >
              {PEOPLE.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}, {p.title}
                </option>
              ))}
            </select>
          </label>
          <Link to="/changes/new" className="btn small yellow">
            New change
          </Link>
          <ResetButton />
        </div>
      </header>
      <main id="main" ref={mainRef}>
        {children}
      </main>
      <footer className="foot">
        <p>
          Cedarline Health is a fictional clinic group. Every person, system and change here is made up, and
          the data stays in this browser.
        </p>
        <p>
          Built by <a href="https://afthab-in.github.io/">Syed Afthab</a>.
        </p>
      </footer>
    </div>
  );
}
