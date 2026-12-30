import type { ReactNode } from 'react';
import type { Conflict } from '../domain/conflicts';
import { nameOf, systemById, type SystemId } from '../domain/org';
import type { Assessment } from '../domain/policy';
import { TYPE_LABEL } from '../domain/policy';
import { BAND_LABEL, type RiskBand } from '../domain/risk';
import type { Change, ChangeType } from '../domain/types';
import { STATUS_LABEL } from '../domain/workflow';

/** Split-flap style digits: each character on its own tile, read out as plain text. */
export function Flap({
  text,
  size = 'md',
  label,
}: {
  text: string;
  size?: 'sm' | 'md' | 'lg';
  label?: string;
}) {
  return (
    <span className={`flap flap-${size}`}>
      <span className="sr-only">{label ?? text}</span>
      <span aria-hidden="true" className="flap-tiles">
        {[...text].map((ch, i) =>
          ch === ':' || ch === ' ' ? (
            <span key={i} className="flap-sep">
              {ch}
            </span>
          ) : (
            <span key={i} className="flap-cell">
              {ch}
            </span>
          ),
        )}
      </span>
    </span>
  );
}

const TYPE_LETTER: Record<ChangeType, string> = { standard: 'S', normal: 'N', emergency: 'E' };

export function TypeMark({ type }: { type: ChangeType }) {
  return (
    <span className={`type-mark type-${type}`} title={`${TYPE_LABEL[type]} change`}>
      <span aria-hidden="true">{TYPE_LETTER[type]}</span>
      <span className="sr-only">{TYPE_LABEL[type]}</span>
    </span>
  );
}

export function TypeLabel({ type }: { type: ChangeType }) {
  return (
    <span className="type-label">
      <TypeMark type={type} />
      <span>{TYPE_LABEL[type]}</span>
    </span>
  );
}

export function RiskMark({ band, score }: { band: RiskBand; score?: number }) {
  const level = band === 'low' ? 1 : band === 'medium' ? 2 : 3;
  return (
    <span className={`risk-mark risk-${band}`}>
      <span className="risk-bars" aria-hidden="true">
        {[1, 2, 3].map((i) => (
          <span key={i} className={i <= level ? 'on' : ''} />
        ))}
      </span>
      <span>
        {BAND_LABEL[band]}
        {score !== undefined ? <span className="risk-score"> {score}</span> : null}
      </span>
    </span>
  );
}

export function SystemNames({ systems, short = false }: { systems: SystemId[]; short?: boolean }) {
  return <>{systems.map((s) => (short ? systemById(s).short : systemById(s).name)).join(', ')}</>;
}

export function Person({ id }: { id: Change['requester'] | undefined }) {
  return <>{nameOf(id)}</>;
}

/** One line for the status column of the board. */
export function statusLine(
  c: Change,
  a: Assessment,
): { text: string; tone: 'blocked' | 'waiting' | 'ok' | 'live' | 'done' | 'muted' } {
  if (c.status === 'awaiting_approval' || c.status === 'scheduled') {
    if (a.blockers.length > 0) return { text: `Blocked: ${a.blockers[0]?.title}`, tone: 'blocked' };
  }
  if (c.status === 'awaiting_approval') {
    return {
      text: `Awaiting ${c.type === 'emergency' ? 'ECAB' : 'CAB'} ${a.approvals.approved.length}/${a.approvals.required.length}`,
      tone: 'waiting',
    };
  }
  if (c.status === 'scheduled')
    return {
      text: a.warnings.length
        ? `Scheduled, ${a.warnings.length} warning${a.warnings.length > 1 ? 's' : ''}`
        : 'Scheduled',
      tone: 'ok',
    };
  if (c.status === 'in_progress') return { text: 'In progress', tone: 'live' };
  if (c.status === 'completed') {
    const o = c.implementation?.outcome;
    if (o === 'failed')
      return {
        text: c.implementation?.rolledBack ? 'Failed, rolled back' : 'Failed, fixed forward',
        tone: 'blocked',
      };
    return { text: o === 'issues' ? 'Done with issues' : 'Done', tone: 'done' };
  }
  return { text: STATUS_LABEL[c.status], tone: 'muted' };
}

export function StatusTag({ c, a }: { c: Change; a: Assessment }) {
  const s = statusLine(c, a);
  return <span className={`status status-${s.tone}`}>{s.text}</span>;
}

export function ConflictList({ conflicts, empty }: { conflicts: Conflict[]; empty?: ReactNode }) {
  if (conflicts.length === 0) return <p className="muted">{empty ?? 'No conflicts.'}</p>;
  return (
    <ul className="conflicts">
      {conflicts.map((c, i) => (
        <li key={`${c.kind}-${c.otherId ?? c.blackoutId ?? i}`} className={`conflict conflict-${c.severity}`}>
          <p className="conflict-head">
            <span className="conflict-sev">{c.severity === 'blocker' ? 'Blocker' : 'Warning'}</span>
            <strong>{c.title}</strong>
          </p>
          <p>{c.detail}</p>
        </li>
      ))}
    </ul>
  );
}

export function Field({
  label,
  error,
  hint,
  children,
  id,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
  id: string;
}) {
  return (
    <div className={`field${error ? ' has-error' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {hint ? (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
      {children}
      {error ? (
        <p className="error" id={`${id}-error`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Loading() {
  return (
    <div className="loading" role="status" aria-live="polite">
      <div className="loading-board" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="loading-row" />
        ))}
      </div>
      <p>Loading the change calendar</p>
    </div>
  );
}
