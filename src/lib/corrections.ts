// Expert review of the cards: the editor's verdicts (right / close / wrong, with the corrected meaning) are
// authoritative for every user. They live in the repository (public/data/corrections.json): everyone reads them,
// only the editor (a GitHub token with write access to the repository, entered on each of his devices) writes them.
import { getJSON, setJSON } from './storage';
import { PREVIEW, STUDENTS, isRav, loadSettings, reviewerName } from './settings';
import type { WordEntry } from './words';
import { altOf, type AltMeaning } from './meanings';

export const REPO = 'ABouhadana/Guemara-words';
const FILE = 'public/data/corrections.json';
const RAW = `https://raw.githubusercontent.com/${REPO}/main/${FILE}`;
const PAGES = `https://abouhadana.github.io/Guemara-words/data/corrections.json`;
const API = `https://api.github.com/repos/${REPO}`;

export type Verdict = 'right' | 'close' | 'wrong';
export type ReviewEntry = {
  verdict: Verdict | 'draft'; // draft: not reviewed yet, notes or a doubt saved
  mainNote?: string; // note on the main meaning, shown under it
  mainFr?: string;
  extras?: import('./lexicon').Proposal[]; // other meanings kept (at most 2, each with its sentence)
  extraNotes?: Record<string, string>;
  doubt?: boolean; // ⚑ the editor's doubt (never shown to learners)
  doubtWhy?: string;
  whyWrong?: string; // private: why the app's meaning was wrong
  meaning?: string; // the expert meaning (wrong: required; close: optional)
  checked: string; // the app's meaning that was reviewed (a later rebuild that changes it needs a new review)
  he: string;
  ref: string;
  date: string;
  by?: string; // reviewer name of the device that saved it
  note?: string; // shown on the card
  causes?: string[]; // why the app got it wrong (for improving the method; not shown to users)
  why?: string; // the editor's explanation of the mistake (not shown to users)
};
export type Reviews = Record<string, ReviewEntry>; // key: card id @ section ref
type File = { updated: string; cards: Reviews };

export const reviewKey = (e: Pick<WordEntry, 'id' | 'ref'>) => `${e.id}@${e.ref}`;

// ---------- reading (everyone) ----------
let current: Reviews = {};
let loading: Promise<Reviews> | null = null;
const listeners = new Set<(r: Reviews) => void>();
const publish = (r: Reviews) => {
  current = r;
  setJSON('reviews', r);
  listeners.forEach((f) => f(r));
};

async function fetchFile(url: string): Promise<File | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    return res.ok ? ((await res.json()) as File) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** The reviews, read once per opening of the app: the repository first (newest), else the site, else the copy kept here. */
export function loadReviews(): Promise<Reviews> {
  if (!loading) {
    loading = (async () => {
      const f = (await fetchFile(`${RAW}?t=${Date.now()}`)) ?? (await fetchFile(PAGES));
      if (f?.cards) publish(f.cards);
      else current = (await getJSON<Reviews>('reviews')) ?? {};
      return current;
    })();
  }
  return loading;
}
export const reviewsNow = () => current;
export function onReviews(f: (r: Reviews) => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** Does the review still apply to this card (the app's meaning is the one that was reviewed)? */
export const stillValid = (e: WordEntry, r?: ReviewEntry) => !!r && r.verdict !== 'draft' && (r.checked === e.meaningEn || (r.verdict !== 'right' && !!r.meaning));
/** A daf term the editor reviewed (and still valid for this card). */
export const isReviewed = (e: WordEntry, r?: ReviewEntry) => stillValid(e, r);

/**
 * The card as the expert reviewed it. Right: the meaning is confirmed, the doubts are removed. Close: the expert's
 * wording (if any) is shown, the app's is still accepted. Wrong: the expert's meaning replaces the app's.
 */
export function applyReview(e: WordEntry, r?: ReviewEntry): WordEntry {
  if (!r || !stillValid(e, r)) return e;
  const keepWarn = e.warn?.filter((w) => w === 'phrase' || w === 'ctx');
  const alts = (r.extras ?? []).map(altOf).filter((x): x is AltMeaning => !!x);
  const extra = {
    mark: 'reviewed' as const,
    ...(alts.length ? { alts } : {}),
    ...(isRav(r.by) ? { rav: { date: r.date, ...(r.verdict !== 'right' && r.meaning && r.meaning !== e.meaningEn ? { set: true, was: e.meaningEn } : {}) } } : {}),
    // the card's own note is private to reviewers (owner, 2026-12-14): not passed to the Learn/Test cards
    ...(r.mainNote ? { mainNote: r.mainNote } : {}),
  };
  if (r.verdict === 'right' || !r.meaning || r.meaning === e.meaningEn) {
    return { ...e, ...extra, warn: keepWarn, altEn: undefined, altFr: undefined, reviewed: 'right' };
  }
  // the editor's meaning is the meaning (no "old meaning still accepted": learners never had another)
  return {
    ...e,
    ...extra,
    meaningEn: r.meaning,
    acceptedEn: [],
    meaningFr: r.mainFr ?? '',
    acceptedFr: [],
    warn: keepWarn?.filter((w) => w !== 'ctx'),
    altEn: undefined,
    altFr: undefined,
    alsoEn: undefined,
    corrected: true,
    reviewed: r.verdict as Verdict,
    sefariaEn: e.meaningEn,
  };
}

// ---------- writing (the editor only) ----------
const toB64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
const fromB64 = (b: string) => decodeURIComponent(escape(atob(b.replace(/\s/g, ''))));
const headers = (token: string) => ({ Authorization: `Bearer ${token.trim()}`, Accept: 'application/vnd.github+json' });

/** True if the token can write to the repository (editor mode on this device). */
export async function checkEditor(token: string): Promise<{ ok: boolean; message: string }> {
  if (!token.trim()) return { ok: false, message: '' };
  try {
    const res = await fetch(API, { headers: headers(token) });
    if (res.status === 401) return { ok: false, message: 'GitHub refused this token (expired or mistyped).' };
    if (!res.ok) return { ok: false, message: `GitHub ${res.status}: this token cannot see ${REPO}.` };
    const d = (await res.json()) as { permissions?: { push?: boolean } };
    return d.permissions?.push ? { ok: true, message: 'Editor mode on: your reviews are published for every user.' } : { ok: false, message: 'This token can read but not write the repository (give it “Contents: Read and write”).' };
  } catch (e) {
    return { ok: false, message: `GitHub unreachable (${(e as Error).message}).` };
  }
}

const PRIVATE = 'https://api.github.com/repos/ABouhadana/Guemara-private';
/** Can this key open the reviewer's private files? */
async function openPrivate(token: string): Promise<{ ok: boolean; lost?: boolean; message: string }> {
  try {
    const res = await fetch(`${PRIVATE}/contents/review-app/cards.json?t=${Date.now()}`, { headers: { ...headers(token), Accept: 'application/vnd.github.raw+json' } });
    if (res.ok) return { ok: true, message: '' };
    return { ok: false, message: res.status === 401 ? 'GitHub refused this key (expired or mistyped).' : res.status === 404 || res.status === 403 ? 'This key cannot open the cards. Please tell Alexandre.' : `GitHub answered ${res.status}. Please try again.` };
  } catch {
    return { ok: false, lost: true, message: 'No connection to GitHub. Please try again.' };
  }
}
/** Opens the cards and saves one small private file with this key: the only sure way to know that the answers will be saved. */
export async function checkReviewer(token: string): Promise<{ ok: boolean; message: string }> {
  const x = await openPrivate(token);
  if (!x.ok) return x;
  try {
    const url = `${PRIVATE}/contents/review-app/key-check.json`;
    const old = await fetch(`${url}?t=${Date.now()}`, { headers: headers(token) });
    const sha = old.ok ? ((await old.json()) as { sha: string }).sha : undefined;
    const put = await fetch(url, { method: 'PUT', headers: { ...headers(token), 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Review: key checked', branch: 'main', content: toB64(JSON.stringify({ checked: new Date().toISOString() })), ...(sha ? { sha } : {}) }) });
    return put.ok ? { ok: true, message: 'This key opens the cards and saves the answers.' } : { ok: false, message: `This key opens the cards but cannot save (GitHub ${put.status}). Please tell Alexandre.` };
  } catch {
    return { ok: false, message: 'No connection to GitHub. Please try again.' };
  }
}

/**
 * Saves (or, with null, removes) one review in the repository. The file is read again just before writing, so two
 * devices saving at the same time never erase each other's reviews (on a conflict, it reads and tries again).
 */
export async function saveReview(token: string, key: string, upd: ReviewEntry | null | ((old: ReviewEntry | undefined) => ReviewEntry | null)): Promise<Reviews> {
  for (let attempt = 1; ; attempt++) {
    const get = await fetch(`${API}/contents/${FILE}?ref=main&t=${Date.now()}`, { headers: headers(token) });
    let sha: string | undefined;
    let file: File = { updated: '', cards: {} };
    if (get.ok) {
      const d = (await get.json()) as { sha: string; content: string };
      sha = d.sha;
      try {
        file = JSON.parse(fromB64(d.content)) as File;
      } catch {
        file = { updated: '', cards: {} };
      }
    } else if (get.status !== 404) throw new Error(`GitHub ${get.status} while reading the reviews`);
    const by = await reviewerName();
    const entry0 = typeof upd === 'function' ? upd(file.cards[key]) : upd;
    const entry = entry0 && by ? { ...entry0, by } : entry0;
    if (entry) file.cards[key] = entry;
    else delete file.cards[key];
    file.updated = new Date().toISOString();
    const what = entry ? `${entry.verdict === 'draft' ? 'note' : entry.verdict}${entry.meaning ? `: ${entry.meaning}` : ''}` : 'review removed';
    const put = await fetch(`${API}/contents/${FILE}`, {
      method: 'PUT',
      headers: { ...headers(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `Expert review ${key.split('@')[1] ?? ''} · ${entry?.he ?? ''} · ${what}${by ? ` by ${by}` : ''}`, content: toB64(JSON.stringify(file, null, 1)), sha, branch: 'main' }),
    });
    if (put.ok) {
      publish(file.cards);
      return file.cards;
    }
    if ((put.status === 409 || put.status === 422) && attempt < 4) continue; // someone saved in between: read again
    throw new Error(`GitHub ${put.status} while saving the review${put.status === 401 || put.status === 403 ? ' (check the editor token)' : ''}`);
  }
}

let editorP: Promise<string | null> | null = null;
/** The editor token of this device if it can write to the repository (checked once per opening of the app). */
export function editorToken(): Promise<string | null> {
  if (!editorP) {
    editorP = (async () => {
      if (PREVIEW) return 'preview'; // the owner's test copy: opens without a key; GitHub refuses this word, so nothing can be saved online
      const t = (await loadSettings()).githubToken?.trim();
      if (!t) return null;
      if (STUDENTS) return (await checkEditor(t)).ok ? t : null;
      const x = await openPrivate(t); // the reviewer's pages need the private repository only
      if (x.lost) editorP = null; // no connection: asked again next time
      return x.ok ? t : null;
    })();
  }
  return editorP;
}
export const resetEditor = () => {
  editorP = null;
};
