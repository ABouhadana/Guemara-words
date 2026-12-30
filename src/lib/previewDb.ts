// Only the owner's private test copy: his answers are saved online with the page itself (owner, 2026-12-30), so that they are the
// same on every device. One document for the general answers, one for each card; `rav/...` is what he saved as the Rav's answers.
import { useEffect, useState } from 'react';

type Snap = { id: string; exists: boolean; data(): Record<string, unknown> | undefined; metadata?: { fromCache?: boolean } };
type Doc = { get(): Promise<Snap>; set(d: Record<string, unknown>): Promise<void> };
type DB = { doc(p: string): Doc; collection(p: string): { limit(n: number): { get(): Promise<{ docs: Snap[]; metadata?: { fromCache?: boolean } }> } } };
type Saved = { date: string };
export type Online = 'wait' | 'yes' | 'no';

let online: Online = 'wait';
const subs = new Set<(x: Online) => void>();
const say = (x: Online) => { online = x; subs.forEach((f) => f(x)); };
export function useOnline(): Online {
  const [x, set] = useState(online);
  useEffect(() => { subs.add(set); set(online); return () => { subs.delete(set); }; }, []);
  return x;
}

const inTime = <T,>(p: Promise<T>, ms = 10000) => new Promise<T>((ok, no) => {
  const t = setTimeout(() => no(new Error('No answer from the online storage.')), ms);
  p.then((x) => { clearTimeout(t); ok(x); }, (e) => { clearTimeout(t); no(new Error((e as Error)?.message || 'The online storage refused.')); });
});
async function open(): Promise<DB> {
  const c = (globalThis as { claude?: { use(x: string): Promise<unknown> } }).claude;
  const db = c ? ((await inTime(c.use('db'))) as DB | null) : null;
  if (!db) throw new Error('The online storage is not open here. Are you signed in to Claude?');
  return db;
}
/** Runs one piece of work online and remembers whether it worked. */
async function run<T>(f: (db: DB) => Promise<T>): Promise<T> {
  try { const x = await f(await open()); say('yes'); return x; } catch (e) { say('no'); throw e; }
}
const body = (s: Snap) => JSON.parse(String(s.data()!.json));
async function all(db: DB, name: string): Promise<Record<string, unknown>> {
  const r = await inTime(db.collection(name).limit(1000).get());
  if (r.metadata?.fromCache) throw new Error('The online storage did not answer in full.');
  return Object.fromEntries(r.docs.map((s) => [s.id, body(s)]));
}
const put = (db: DB, path: string, x: unknown) => inTime(db.doc(path).set({ json: JSON.stringify(x), at: new Date().toISOString() }));

const read = async (db: DB, file: string): Promise<unknown> =>
  file === 'card-answers.json' ? { cards: await all(db, 'cards') } : ((await all(db, 'answers')).general ?? null);

export const isAnswers = (file: string) => file === 'answers.json' || file === 'card-answers.json';
export const readOnline = <T,>(file: string) => run((db) => read(db, file)) as Promise<T | null>;
/** Reads again just before writing, and writes only what is different. */
export const updateOnline = <T,>(file: string, change: (old: T | null) => T): Promise<T> => run(async (db) => {
  const old = (await read(db, file)) as T | null;
  const was = JSON.stringify(old);
  const next = change(old);
  if (file === 'card-answers.json') {
    const a = (old as { cards: Record<string, unknown> } | null)?.cards ?? {};
    const b = (next as unknown as { cards: Record<string, unknown> }).cards;
    for (const n of Object.keys(b)) if (JSON.stringify(a[n]) !== JSON.stringify(b[n])) await put(db, `cards/${n}`, b[n]);
  } else if (JSON.stringify(next) !== was) await put(db, 'answers/general', next);
  return next;
});

// ---------- the Rav's answers ----------
export type RavSaved = Record<string, Saved & { confirmed?: string }>; // "card-22", "general"
export const readRav = () => run((db) => all(db, 'rav')) as Promise<RavSaved>;
export const saveRav = (x: Record<string, unknown>) => run(async (db) => {
  for (const [k, v] of Object.entries(x)) await put(db, `rav/${k}`, v);
  const back = await all(db, 'rav'); // read again: only what is really there counts
  for (const [k, v] of Object.entries(x)) if (JSON.stringify(back[k]) !== JSON.stringify(v)) throw new Error('One answer was not saved.');
  return back as RavSaved;
});
