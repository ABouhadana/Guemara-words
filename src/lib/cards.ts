// "Cards to review": the list of all the cards (made in the private repository when a card has gone through the process)
// and what the reviewer decided on each one (card-answers.json, private). Owner, 2026-12-29.
import { useEffect, useState } from 'react';
import { LEXICON } from './lexicon';
import type { Edit } from './reviewCard';
import { newer } from './general';
import { answersFile, asideOldTestAnswers, readPrivate, updatePrivate } from './privateData';
import { reviewerName } from './settings';
import { getJSON, setJSON } from './storage';
import type { SaveState } from './useAnswers';

export type CardRow = {
  n: string; he: string; en: string; level?: number;
  processed?: boolean; version?: string; // version: changes each time the card is processed again; his answer counts for one version only
  kind?: 'changed' | 'same' | 'new'; why?: string;
  back?: string; // a card that comes back to the reviewer: the reason, shown at the top of the card (owner, 2026-12-31)
  example?: boolean; // the owner's test copy: a card that did not go through the process yet
  hold?: string; // held back (owner, 2026-12-31): shown in its place as "Not ready yet", only to look at; never in the review. The text is the reason
  doubt?: boolean; note?: string; // his marks from before this review
  find?: [string[], string[], string[]]; // for the search: other spellings, English and French of every meaning
};
export type CardsFile = { made: string; test?: boolean; cards: CardRow[] };
/** What he decided on a card. done: confirmed, or "Do not keep this card"; null = opened again. */
export type CardAnswer = { date: string; by?: string; version?: string; done?: 'confirmed' | 'notkept' | null; doubt?: boolean; doubtWhy?: string; note?: string; edit?: Edit; final?: unknown;
  phrase?: 'keep' }; // a card of three words or more: he chose to keep it (owner, 2026-12-31) // final: the card as he confirmed it
type AnswersFile = { cards: Record<string, CardAnswer> };

export type Filter = 'changed' | 'same' | 'new' | 'confirmed';
export type Mark = 'doubt' | 'note';
export type View = { tab: 'yes' | 'no' | 'words'; only: Filter[]; marks: Mark[]; level: number };
export type Queue = { ids: string[]; at: number; label: string };
type Store = { list: CardRow[] | null; test: boolean; answers: Record<string, CardAnswer>; skipped: string[]; view: View; queue: Queue | null; ready: boolean; state: SaveState; error: string };

const LOCAL = 'review-card-answers';
const SKIPPED = 'review-card-skipped';
let store: Store = { list: null, test: false, answers: {}, skipped: [], view: { tab: 'yes', only: [], marks: [], level: 0 }, queue: null, ready: false, state: 'saved', error: '' };
const subs = new Set<(s: Store) => void>();
const put = (x: Partial<Store>) => { store = { ...store, ...x }; subs.forEach((f) => f(store)); };
let loading: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let busy = false;
const dirty = new Set<string>();

export function loadCards(): Promise<void> {
  loading ??= (async () => {
    try {
      await asideOldTestAnswers([LOCAL, SKIPPED]);
      const [f, mine, saved, skipped] = await Promise.all([readPrivate<CardsFile>('cards.json'), getJSON<Record<string, CardAnswer>>(LOCAL), answersFile('card-answers.json').then((x) => readPrivate<AnswersFile>(x)), getJSON<string[]>(SKIPPED)]);
      for (const [n, a] of Object.entries(mine ?? {})) if (!saved?.cards[n] || a.date > saved.cards[n].date) dirty.add(n); // decided while the connection was missing
      put({ list: f?.cards ?? [], test: !!f?.test, answers: newer(newer(mine ?? {}, saved?.cards), store.answers), skipped: skipped ?? [], ready: true, error: '' });
      if (dirty.size) flushCards();
    } catch (e) {
      put({ ready: true, error: (e as Error).message });
      loading = null;
    }
  })();
  return loading;
}

export const reloadCards = () => { loading = null; return loadCards(); };

export async function flushCards(): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null; }
  if (busy) { timer = setTimeout(flushCards, 1500); return; }
  if (!dirty.size) return;
  busy = true;
  const ids = [...dirty];
  dirty.clear();
  put({ state: 'saving' });
  try {
    const by = await reviewerName();
    const mine = Object.fromEntries(ids.map((n) => [n, { ...store.answers[n], by }]));
    const names = ids.length > 4 ? `${ids.length} cards` : `card ${ids.join(', ')}`;
    const all = await updatePrivate<AnswersFile>(await answersFile('card-answers.json'), (old) => ({ cards: newer(old?.cards, mine) }), `Review: ${names} by ${by}`);
    const answers = newer(all.cards, store.answers);
    put({ answers, state: dirty.size ? 'waiting' : 'saved', error: '' });
    setJSON(LOCAL, answers);
    if (dirty.size) timer = setTimeout(flushCards, 3000);
  } catch (e) {
    ids.forEach((n) => dirty.add(n));
    put({ state: 'error', error: (e as Error).message });
  } finally {
    busy = false;
  }
}

export function setCard(n: string, x: Partial<CardAnswer>, now = false) {
  const { by: _by, ...old } = store.answers[n] ?? { date: '' };
  const c = store.list?.find((y) => y.n === n);
  const again = x.edit && !x.done && old.done === 'confirmed' ? { done: null } : {}; // a card he changes again must be confirmed again
  const answers = { ...store.answers, [n]: { ...old, ...again, ...x, ...(x.done ? { version: c?.version } : {}), date: new Date().toISOString() } };
  dirty.add(n);
  put({ answers, state: 'waiting', skipped: x.done ? store.skipped.filter((y) => y !== n) : store.skipped });
  setJSON(LOCAL, answers); // on the device at once
  if (x.done) setJSON(SKIPPED, store.skipped);
  if (timer) clearTimeout(timer);
  timer = setTimeout(flushCards, now ? 0 : 3000);
}
/** "Yes, and change card N too": that card comes next. */
export function bringNext(n: string) {
  const q = store.queue;
  if (!q || !store.list?.some((x) => x.n === n && x.processed && !x.hold)) return;
  const ids = q.ids.filter((x, i) => x !== n || i <= q.at);
  ids.splice(q.at + 1, 0, n);
  put({ queue: { ...q, ids } });
}
export const setView = (v: Partial<View>) => put({ view: { ...store.view, ...v } });
export const openQueue = (ids: string[], at: number, label: string) => put({ queue: { ids, at, label } });
/** Goes to another card of the list in use; passing over a card that is not confirmed marks it "Skipped"; it keeps its place in the list. */
export function step(d: 1 | -1, skip = false) {
  const q = store.queue;
  if (!q) return;
  if (skip) {
    const n = q.ids[q.at];
    const c = store.list!.find((x) => x.n === n)!;
    if (!doneOf(c, store.answers) && !store.skipped.includes(n)) { const skipped = [...store.skipped, n]; put({ skipped }); setJSON(SKIPPED, skipped); }
  }
  put({ queue: { ...q, at: q.at + d } });
}

export function useCards(): Store {
  const [x, setX] = useState(store);
  useEffect(() => {
    subs.add(setX);
    setX(store);
    loadCards();
    return () => { subs.delete(setX); };
  }, []);
  return x;
}

// ---------- what a card is ----------
/** Done in this review, for this version of the card: a card processed again comes back. */
export const doneOf = (c: CardRow, a: Record<string, CardAnswer>) => { const x = a[c.n]; return !c.hold && x?.done && x.version === c.version ? x.done : null; };
/** Ready for the reviewer: processed and not held back. */
export const readyOf = (c: CardRow) => !!c.processed && !c.hold;
export const doubtOf = (c: CardRow, a: Record<string, CardAnswer>) => a[c.n]?.doubt ?? !!c.doubt;
export const noteOf = (c: CardRow, a: Record<string, CardAnswer>) => a[c.n]?.note ?? c.note ?? '';
/** A phrase of three words or more: the reviewer is asked whether to remove the card (owner, 2026-12-31). */
export const isPhrase = (c: CardRow) => c.he.trim().split(/[\s\u05BE]+/).filter(Boolean).length >= 3;
export const nameOf = (c: CardRow) => (c.kind === 'new' || c.n[0] === 'w' ? 'New card' : `Card ${c.n}`);

export const FILTERS: [Filter, string][] = [['changed', 'Changed'], ['same', 'Same meaning'], ['new', 'New card'], ['confirmed', '✓ Confirmed']];
export const MARKS: [Mark, string][] = [['doubt', '⚑ Doubt'], ['note', '✎ Card note']];

/** The cards of the page: the filters of one group add up, the two groups narrow each other. */
export function choose(s: Pick<Store, 'answers' | 'skipped' | 'view'>, list: CardRow[]) {
  const { view: v, answers: a } = s;
  const isF = (k: Filter, c: CardRow) => !c.hold && (k === 'confirmed' ? !!doneOf(c, a) : !doneOf(c, a) && c.kind === k);
  const yes = v.tab === 'yes';
  const isM = (k: Mark, c: CardRow) => !(yes && c.hold) && (k === 'doubt' ? doubtOf(c, a) : !!noteOf(c, a).trim());
  const pool = list.filter((c) => !!c.processed === yes && (!v.level || c.level === v.level));
  const only = yes ? v.only : [];
  const okF = (c: CardRow) => !only.length || only.some((k) => isF(k, c));
  const okM = (c: CardRow) => !v.marks.length || v.marks.some((k) => isM(k, c));
  const sk = new Set(s.skipped);
  const shown = pool.filter((c) => okM(c) && okF(c) && (!yes || only.length || v.marks.length || !doneOf(c, a)))
    .sort((x, y) => Number(!!doneOf(x, a)) - Number(!!doneOf(y, a)));
  const queue = shown.filter((c) => !c.hold); // a card held back keeps its place in the list, but is never in the review
  const at = queue.findIndex((c) => !doneOf(c, a) && !sk.has(c.n)); // the order never changes (owner, 2026-12-31): "Review" opens the first card he did not pass over
  const names = [
    FILTERS.filter(([k]) => only.includes(k)).map(([, l]) => l).join(' or '),
    MARKS.filter(([k]) => v.marks.includes(k)).map(([, l]) => l).join(' or '),
  ].filter(Boolean).join(', with ');
  return {
    shown, queue, first: Math.max(at, 0), names, chosen: only.length + v.marks.length,
    countF: (k: Filter) => pool.filter((c) => isF(k, c) && okM(c)).length,
    countM: (k: Mark) => pool.filter((c) => isM(k, c) && okF(c)).length,
  };
}

// ---------- the search (owner, 2026-12-30): card number, Hebrew or Aramaic, English or French ----------
const FINAL: Record<string, string> = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' };
const heb = (x: string) => x.normalize('NFD').replace(/[\u05BE\s]+/g, ' ').replace(/[^\u05D0-\u05EA ]/g, '').replace(/[ךםןףץ]/g, (l) => FINAL[l]).trim();
const latin = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/œ/g, 'oe').replace(/[^a-z0-9]+/g, ' ').trim();
const short = (x: string) => x.replace(/[וי]/g, ''); // with or without a vav or a yud: the same word
type Words = { he: string[]; la: string[] };
const made = new WeakMap<CardRow, Words>();
let core: Map<string, string> | null = null; // the French of the word list; made at the first search (lexicon.ts and this file load each other)
function wordsOf(c: CardRow): Words {
  let w = made.get(c);
  if (!w) {
    core ??= new Map(LEXICON.map((x) => [String(x.n), x.fr]));
    const [also, en, fr] = c.find ?? [[], [], []];
    const parts = [c.en, ...en, ...(c.find ? fr : [core.get(c.n) ?? ''])].flatMap((x) => [x, ...x.split(/[;/,?]/)]);
    made.set(c, (w = { he: [c.he, ...also].map(heb).filter(Boolean), la: [...new Set(parts.map(latin).filter(Boolean))] }));
  }
  return w;
}
/** 0 = the best; null = not found. */
function rank(c: CardRow, q: string): number | null {
  const num = q.trim().toLowerCase().replace(/^(card|carte|n°|n|no|#)[\s.°]*(?=\d)/, '');
  if (/^w?\d+$/.test(num)) return c.n === num ? 0 : c.n.startsWith(num) ? 1 : null;
  const { he, la } = wordsOf(c);
  const best = (r: (number | null)[]) => { const x = r.filter((y): y is number => y !== null); return x.length ? Math.min(...x) : null; };
  const h = heb(q);
  if (h) return best(he.map((x) => (x === h ? 0 : x.startsWith(h) ? 1 : x.includes(h) ? 2 : short(h).length > 1 && short(x).startsWith(short(h)) ? 3 : null)));
  const l = latin(q);
  if (!l) return null;
  return best(la.map((x) => (x === l ? 0 : x.startsWith(`${l} `) ? 1 : x.startsWith(l) ? 2 : l.split(' ').every((p) => ` ${x}`.includes(` ${p}`)) ? 3 : null)));
}
/** The cards of the search, the best first. It looks in all the cards, whatever the filters. */
export const search = (list: CardRow[], q: string) =>
  list.map((c) => [rank(c, q), c] as const).filter((x): x is readonly [number, CardRow] => x[0] !== null).sort((a, b) => a[0] - b[0]).map(([, c]) => c);

/** What is known now, for the students' cards (src/lib/studentCards.ts). */
export const answersNow = () => store.answers;
export const rowNow = () => store.list ?? [];
