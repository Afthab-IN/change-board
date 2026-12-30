import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { PersonId } from '../domain/org';
import { assess, type Assessment } from '../domain/policy';
import { DEMO_NOW, seedBlackouts, seedChanges } from '../domain/seed';
import type { Change } from '../domain/types';
import type { Context, Result } from '../domain/workflow';
import { db } from './db';

export type LoadState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready' };

interface Settings {
  actingAs: PersonId;
  startHereHidden: boolean;
}

const DEFAULT_SETTINGS: Settings = { actingAs: 'rokoye', startHereHidden: false };
/** Bump when the seed changes so returning visitors get the new data. */
const SEED_VERSION = 'v2';

interface StoreValue {
  load: LoadState;
  changes: Change[];
  byId: Map<string, Change>;
  blackouts: ReturnType<typeof seedBlackouts>;
  now: number;
  settings: Settings;
  setSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  assessmentOf: (c: Change) => Assessment;
  context: () => Context;
  /** Run a workflow action and persist the result. Returns the error, if any. */
  run: (action: (ctx: Context) => Result) => string | undefined;
  saveDraft: (c: Change) => Promise<void>;
  nextId: () => string;
  resetDemo: () => Promise<void>;
}

const StoreContext = createContext<StoreValue | null>(null);

async function readSettings(): Promise<Settings> {
  const rows = await db.settings.toArray();
  const s = { ...DEFAULT_SETTINGS };
  for (const r of rows) {
    if (r.key === 'actingAs' && typeof r.value === 'string') s.actingAs = r.value as PersonId;
    if (r.key === 'startHereHidden' && typeof r.value === 'boolean') s.startHereHidden = r.value;
  }
  return s;
}

async function loadOrSeed(): Promise<Change[]> {
  const version = await db.settings.get('seedVersion');
  const count = await db.changes.count();
  if (count === 0 || version?.value !== SEED_VERSION) {
    const seed = seedChanges();
    await db.transaction('rw', db.changes, db.settings, async () => {
      await db.changes.clear();
      await db.changes.bulkPut(seed);
      await db.settings.put({ key: 'seedVersion', value: SEED_VERSION });
    });
    return seed;
  }
  return db.changes.toArray();
}

const byNumber = (a: Change, b: Change) => a.id.localeCompare(b.id, 'en', { numeric: true });

export function StoreProvider({ children }: { children: ReactNode }) {
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const [changes, setChanges] = useState<Change[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const blackouts = useMemo(() => seedBlackouts(), []);
  const changesRef = useRef(changes);
  changesRef.current = changes;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadOrSeed(), readSettings()])
      .then(([rows, s]) => {
        if (cancelled) return;
        setChanges(rows.sort(byNumber));
        setSettings(s);
        setLoad({ status: 'ready' });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setLoad({
          status: 'error',
          message: e instanceof Error ? e.message : 'The browser would not open its local database.',
        });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const byId = useMemo(() => new Map(changes.map((c) => [c.id, c])), [changes]);

  // Assessments are cached per change object and thrown away whenever any change is written.
  const cache = useMemo(() => new WeakMap<Change, Assessment>(), [changes]); // eslint-disable-line react-hooks/exhaustive-deps
  const assessmentOf = useCallback(
    (c: Change) => {
      let a = cache.get(c);
      if (!a) {
        a = assess(c, changes, blackouts, DEMO_NOW);
        cache.set(c, a);
      }
      return a;
    },
    [cache, changes, blackouts],
  );

  const setSetting = useCallback(<K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings((s) => ({ ...s, [key]: value }));
    void db.settings.put({ key, value });
  }, []);

  const context = useCallback(
    (): Context => ({
      all: changesRef.current,
      blackouts,
      now: DEMO_NOW,
      actor: settingsRef.current.actingAs,
    }),
    [blackouts],
  );

  const write = useCallback((c: Change) => {
    const next = [...changesRef.current.filter((x) => x.id !== c.id), c].sort(byNumber);
    changesRef.current = next;
    setChanges(next);
    void db.changes.put(c);
  }, []);

  const run = useCallback(
    (action: (ctx: Context) => Result) => {
      const r = action(context());
      if (!r.ok) return r.error;
      write(r.change);
      return undefined;
    },
    [context, write],
  );

  const saveDraft = useCallback(async (c: Change) => write(c), [write]);

  const nextId = useCallback(() => {
    const max = Math.max(1000, ...changesRef.current.map((c) => Number(c.id.replace(/\D/g, '')) || 0));
    return `CHG-${max + 1}`;
  }, []);

  const resetDemo = useCallback(async () => {
    const seed = seedChanges();
    await db.transaction('rw', db.changes, db.settings, async () => {
      await db.changes.clear();
      await db.changes.bulkPut(seed);
      await db.settings.clear();
      await db.settings.put({ key: 'seedVersion', value: SEED_VERSION });
    });
    setChanges(seed.sort(byNumber));
    setSettings(DEFAULT_SETTINGS);
  }, []);

  const value = useMemo<StoreValue>(
    () => ({
      load,
      changes,
      byId,
      blackouts,
      now: DEMO_NOW,
      settings,
      setSetting,
      assessmentOf,
      context,
      run,
      saveDraft,
      nextId,
      resetDemo,
    }),
    [
      load,
      changes,
      byId,
      blackouts,
      settings,
      setSetting,
      assessmentOf,
      context,
      run,
      saveDraft,
      nextId,
      resetDemo,
    ],
  );
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const s = useContext(StoreContext);
  if (!s) throw new Error('useStore outside StoreProvider');
  return s;
}
