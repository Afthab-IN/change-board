import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PEOPLE, SITES, SYSTEMS, nameOf, type PersonId, type SiteId, type SystemId } from '../domain/org';
import {
  assess,
  CATALOGUE,
  ROLE_LABEL,
  SITE_SETS,
  templateById,
  TYPE_LABEL,
  TYPE_RULES,
  validateForSubmit,
  type FieldErrors,
} from '../domain/policy';
import { DEFAULT_ANSWERS, QUESTIONS, type RiskAnswers } from '../domain/risk';
import {
  addDays,
  dateKeyOf,
  formatDuration,
  fromLocalInput,
  MINUTE,
  parseDateKey,
  toLocalInput,
  zonedToUtc,
} from '../domain/time';
import type { Change, ChangeType } from '../domain/types';
import { submit } from '../domain/workflow';
import { ConflictList, Field, RiskMark, TypeMark } from '../components/ui';
import { useStore } from '../state/store';
import { NotFound } from './NotFound';

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240, 300, 360, 480, 600, 720];

function blank(id: string, now: number, actor: PersonId): Change {
  // Default to 19:00 Eastern a week from the demo clock: after clinic hours, with time for the CAB.
  const start = zonedToUtc({ ...parseDateKey(addDays(dateKeyOf(now), 7)), hour: 19, minute: 0 });
  return {
    id,
    title: '',
    description: '',
    type: 'normal',
    systems: [],
    sites: [],
    requester: actor,
    implementer: PEOPLE.find((p) => p.id === actor)?.it ? actor : 'tlindqvist',
    window: { start, end: start + 60 * MINUTE },
    answers: { ...DEFAULT_ANSWERS },
    backoutPlan: '',
    testEvidence: '',
    status: 'draft',
    createdAt: now,
    approvals: [],
    log: [],
  };
}

export default function ChangeForm() {
  const { id } = useParams();
  const { byId, now, settings, changes, blackouts, nextId, saveDraft, run } = useStore();
  const navigate = useNavigate();
  const existing = id ? byId.get(id) : undefined;
  const [draft, setDraft] = useState<Change>(() => existing ?? blank(nextId(), now, settings.actingAs));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string>();

  const others = useMemo(() => changes.filter((c) => c.id !== draft.id), [changes, draft.id]);
  const a = useMemo(() => assess(draft, others, blackouts, now), [draft, others, blackouts, now]);

  if (id && !existing) return <NotFound title={`No change with the ID ${id}`} />;
  if (existing && existing.status !== 'draft')
    return (
      <NotFound
        title={`${existing.id} is no longer a draft`}
        body="Submitted changes are not edited in place. Move the window or cancel it from the change page."
      />
    );

  const set = <K extends keyof Change>(key: K, value: Change[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setAnswer = <K extends keyof RiskAnswers>(key: K, value: RiskAnswers[K]) =>
    setDraft((d) => ({ ...d, answers: { ...d.answers, [key]: value } }));
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const minutes = Math.round((draft.window.end - draft.window.start) / MINUTE);

  const chooseType = (type: ChangeType) =>
    setDraft((d) => ({ ...d, type, templateId: type === 'standard' ? d.templateId : undefined }));
  const chooseTemplate = (templateId: string) => {
    const t = templateById(templateId);
    if (!t) return set('templateId', undefined);
    setDraft((d) => ({
      ...d,
      templateId,
      systems: t.systems,
      answers: { ...t.answers },
      title: d.title || t.title,
      description: d.description || t.description,
      backoutPlan: t.backoutPlan,
      testEvidence: t.testEvidence,
      sites: t.maxSites === 1 ? d.sites.slice(0, 1) : d.sites,
      window: { start: d.window.start, end: d.window.start + Math.min(t.maxMinutes, minutes) * MINUTE },
    }));
  };

  const persist = async (): Promise<Change> => {
    const saved: Change = existing
      ? draft
      : { ...draft, log: [{ at: now, by: settings.actingAs, text: 'Raised as a draft.' }] };
    await saveDraft(saved);
    return saved;
  };

  const onSave = async () => {
    const saved = await persist();
    navigate(`/changes/${saved.id}`);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const errs = validateForSubmit(draft, now);
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      setSubmitError('Some fields need attention before this can go to the CAB.');
      document.getElementById(`f-${Object.keys(errs)[0]}`)?.focus();
      return;
    }
    const saved = await persist();
    const err = run((ctx) => submit(saved, ctx));
    if (err) {
      setSubmitError(err);
      return;
    }
    navigate(`/changes/${saved.id}`);
  };

  return (
    <section className="page">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link to="/changes">Register</Link> <span aria-hidden="true">/</span>{' '}
        {existing ? <span className="mono">{existing.id}</span> : 'New'}
      </nav>
      <header className="page-head">
        <h1>{existing ? `Edit ${existing.id}` : 'New change request'}</h1>
        <p className="lede">
          The panel on the right updates as you type: risk score, conflicts, who must approve, and whether a
          standard change still fits its template.
        </p>
      </header>

      <form className="form-grid" onSubmit={onSubmit} noValidate>
        <div className="form-main">
          <fieldset className="type-pick">
            <legend>Change type</legend>
            {(Object.keys(TYPE_LABEL) as ChangeType[]).map((t) => (
              <label key={t} className={`type-opt${draft.type === t ? ' on' : ''}`}>
                <input
                  type="radio"
                  name="type"
                  value={t}
                  checked={draft.type === t}
                  onChange={() => chooseType(t)}
                />
                <span className="type-opt-head">
                  <TypeMark type={t} /> {TYPE_LABEL[t]}
                </span>
                <span className="hint">{TYPE_RULES[t].summary}</span>
              </label>
            ))}
          </fieldset>

          {draft.type === 'standard' ? (
            <Field id="f-templateId" label="Standard change template" error={errors.templateId}>
              <select
                id="f-templateId"
                value={draft.templateId ?? ''}
                onChange={(e) => chooseTemplate(e.target.value)}
              >
                <option value="">Pick from the catalogue</option>
                {CATALOGUE.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.id}: {t.title}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}

          <Field id="f-title" label="Title" error={errors.title}>
            <input
              id="f-title"
              value={draft.title}
              onChange={(e) => set('title', e.target.value)}
              aria-invalid={!!errors.title}
            />
          </Field>
          <Field id="f-description" label="What will change, and why" error={errors.description}>
            <textarea
              id="f-description"
              rows={3}
              value={draft.description}
              onChange={(e) => set('description', e.target.value)}
            />
          </Field>

          <fieldset className="chips" aria-describedby={errors.systems ? 'f-systems-error' : undefined}>
            <legend>Systems</legend>
            {SYSTEMS.map((s) => (
              <label key={s.id} className={`chip${draft.systems.includes(s.id) ? ' on' : ''}`}>
                <input
                  type="checkbox"
                  id={s.id === SYSTEMS[0]?.id ? 'f-systems' : undefined}
                  checked={draft.systems.includes(s.id)}
                  onChange={() => set('systems', toggle<SystemId>(draft.systems, s.id))}
                />
                {s.name}
              </label>
            ))}
            {errors.systems ? (
              <p className="error" id="f-systems-error">
                {errors.systems}
              </p>
            ) : null}
          </fieldset>

          <fieldset className="chips" aria-describedby={errors.sites ? 'f-sites-error' : undefined}>
            <legend>Sites affected</legend>
            <div className="chip-tools">
              {SITE_SETS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  className="btn small ghost"
                  onClick={() => set('sites', s.sites)}
                >
                  {s.label}
                </button>
              ))}
              <button type="button" className="btn small ghost" onClick={() => set('sites', [])}>
                None
              </button>
            </div>
            {SITES.map((s) => (
              <label key={s.id} className={`chip${draft.sites.includes(s.id) ? ' on' : ''}`}>
                <input
                  type="checkbox"
                  id={s.id === SITES[0]?.id ? 'f-sites' : undefined}
                  checked={draft.sites.includes(s.id)}
                  onChange={() => set('sites', toggle<SiteId>(draft.sites, s.id))}
                />
                {s.name}
              </label>
            ))}
            {errors.sites ? (
              <p className="error" id="f-sites-error">
                {errors.sites}
              </p>
            ) : null}
          </fieldset>

          <div className="row2">
            <Field
              id="f-window"
              label="Window starts (Eastern time)"
              error={errors.window}
              hint="All sites are on Eastern time."
            >
              <input
                id="f-window"
                type="datetime-local"
                value={toLocalInput(draft.window.start)}
                onChange={(e) => {
                  const s = fromLocalInput(e.target.value);
                  if (s !== undefined) set('window', { start: s, end: s + minutes * MINUTE });
                }}
              />
            </Field>
            <Field id="f-duration" label="Length">
              <select
                id="f-duration"
                value={DURATIONS.includes(minutes) ? minutes : ''}
                onChange={(e) =>
                  set('window', {
                    start: draft.window.start,
                    end: draft.window.start + Number(e.target.value) * MINUTE,
                  })
                }
              >
                {!DURATIONS.includes(minutes) ? (
                  <option value="">{formatDuration(minutes * MINUTE)}</option>
                ) : null}
                {DURATIONS.map((m) => (
                  <option key={m} value={m}>
                    {formatDuration(m * MINUTE)}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="row2">
            <Field id="f-requester" label="Requested by">
              <select
                id="f-requester"
                value={draft.requester}
                onChange={(e) => set('requester', e.target.value as PersonId)}
              >
                {PEOPLE.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="f-implementer" label="Implementer" error={errors.implementer}>
              <select
                id="f-implementer"
                value={draft.implementer}
                onChange={(e) => set('implementer', e.target.value as PersonId)}
              >
                {PEOPLE.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <fieldset className="questions">
            <legend>Risk questions</legend>
            {QUESTIONS.map((q) => {
              const line = a.risk.lines.find((l) => l.question === q.text);
              if (q.derived)
                return (
                  <div key={q.id} className="q q-derived">
                    <p className="q-text">{q.text}</p>
                    <p className="hint">{q.help}</p>
                    <p className="q-answer">
                      {line?.answer} <span className="q-pts">{line?.points} pts</span>
                    </p>
                  </div>
                );
              const key = q.id as keyof RiskAnswers;
              return (
                <div key={q.id} className="q" role="radiogroup" aria-labelledby={`q-${q.id}`}>
                  <p className="q-text" id={`q-${q.id}`}>
                    {q.text}
                  </p>
                  <p className="hint">{q.help}</p>
                  <div className="q-opts">
                    {q.options.map((o) => (
                      <label key={o.value} className={`q-opt${draft.answers[key] === o.value ? ' on' : ''}`}>
                        <input
                          type="radio"
                          name={`q-${q.id}`}
                          value={o.value}
                          checked={draft.answers[key] === o.value}
                          onChange={() => setAnswer(key, o.value as RiskAnswers[typeof key])}
                        />
                        <span>{o.label}</span>
                        <span className="q-pts">{o.points}</span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </fieldset>

          <Field
            id="f-backoutPlan"
            label="Backout plan"
            error={errors.backoutPlan}
            hint="How you will undo it, and how long that takes."
          >
            <textarea
              id="f-backoutPlan"
              rows={3}
              value={draft.backoutPlan}
              onChange={(e) => set('backoutPlan', e.target.value)}
            />
          </Field>
          <Field
            id="f-testEvidence"
            label="Test evidence"
            error={errors.testEvidence}
            hint="Where and how it was tested, or why it cannot be."
          >
            <textarea
              id="f-testEvidence"
              rows={2}
              value={draft.testEvidence}
              onChange={(e) => set('testEvidence', e.target.value)}
            />
          </Field>

          {draft.type === 'emergency' ? (
            <div className="row2">
              <Field id="f-incident" label="Incident" error={errors.incident} hint="For example INC-2291.">
                <input
                  id="f-incident"
                  value={draft.incident ?? ''}
                  onChange={(e) => set('incident', e.target.value)}
                />
              </Field>
              <Field id="f-justification" label="Why it cannot wait for the CAB" error={errors.justification}>
                <textarea
                  id="f-justification"
                  rows={2}
                  value={draft.justification ?? ''}
                  onChange={(e) => set('justification', e.target.value)}
                />
              </Field>
            </div>
          ) : null}

          {submitError ? (
            <p className="form-error" role="alert">
              {submitError}
            </p>
          ) : null}
          <div className="form-actions">
            <button type="submit" className="btn yellow">
              Submit
            </button>
            <button type="button" className="btn ghost" onClick={onSave}>
              Save draft
            </button>
            <Link to={existing ? `/changes/${existing.id}` : '/'} className="btn ghost">
              Discard
            </Link>
          </div>
        </div>

        <aside className="form-side" aria-label="Live assessment">
          <div className="side-card">
            <h2>Risk</h2>
            <p className="big-score">
              <span>{a.risk.score}</span>
              <span className="muted"> / {a.risk.max}</span>
            </p>
            <RiskMark band={a.risk.band} />
            {a.risk.floors.map((f) => (
              <p key={f.id} className="small">
                Raised to {f.band}: {f.text}
              </p>
            ))}
          </div>
          <div className="side-card" aria-live="polite">
            <h2>
              Conflicts{' '}
              <span className="count">
                {a.blockers.length} blockers, {a.warnings.length} warnings
              </span>
            </h2>
            <ConflictList
              conflicts={draft.systems.length ? a.conflicts : []}
              empty={draft.systems.length ? 'The window is clear.' : 'Pick systems to check the window.'}
            />
          </div>
          {draft.type === 'standard' ? (
            <div className="side-card">
              <h2>Standard change check</h2>
              {a.standardIssues.length === 0 ? (
                <p>Fits {draft.templateId}. It will be scheduled without a CAB meeting.</p>
              ) : (
                <ul className="issues">
                  {a.standardIssues.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className="side-card">
              <h2>{draft.type === 'emergency' ? 'Emergency CAB' : 'CAB'} approvals</h2>
              <ul className="who">
                {a.approvals.required.map((r) => (
                  <li key={r.key}>
                    <strong>{ROLE_LABEL[r.role]}</strong>: {r.candidates.map(nameOf).join(' or ')}
                  </li>
                ))}
              </ul>
              {draft.type === 'normal' ? (
                <p className={a.lead.late ? 'small warn' : 'small muted'}>
                  {a.lead.businessDays} business days of notice; policy asks for {a.lead.required}.
                  {a.lead.late ? ' This would be a late change.' : ''}
                </p>
              ) : null}
            </div>
          )}
        </aside>
      </form>
    </section>
  );
}
