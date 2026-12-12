// Lexique 500: the core vocabulary (replaces the 200-word list). The words, their English and their French are
// exactly those of the Lexique PDF (src/data/lexique-500.json). Places in the Bavli for each word are prepared once
// (scripts/lexicon.ts → public/data/lexicon.json); what each source proposes will be in lexicon-sources.json.
// The editor's decisions (verification screen) live in the repository, like the expert reviews of the cards.
import LEX from '../data/lexique-500.json';
import { getJSON, setJSON } from './storage';
import { PREPARED_BASE, variants } from './shared';
import { normWord } from './hebrew';
import { REPO } from './corrections';
import type { WordEntry } from './words';
import type { Source } from './sefaria';

export type LexWord = { n: number; level: number; series: number; theme: string; he: string; en: string; fr: string };
export const LEXICON: LexWord[] = (LEX as { words: LexWord[] }).words;
export const LEX_BY_N = new Map(LEXICON.map((w) => [w.n, w]));
export const LEVEL_NAMES: Record<number, string> = { 1: 'Débutant', 2: 'Élémentaire', 3: 'Intermédiaire', 4: 'Avancé' };
export const SERIES = [...new Map(LEXICON.map((w) => [w.series, { series: w.series, level: w.level, theme: w.theme }])).values()];

/** Card id of a lexicon word (other than the old list's "m:n", so old progress is not mixed with the new list). */
export const lexId = (n: number) => `lx:${n}`;
export const isLexId = (id: string) => id.startsWith('lx:');
export const lexN = (id: string) => Number(id.slice(3));
/** The word as written, without the trailing question mark. */
export const lexTerm = (w: LexWord) => w.he.replace(/[?!]/g, '').trim();

// ---------- places in the Bavli (prepared once) ----------
export type LexContext = { ref: string; he: string; hlStart: number; hlEnd: number; enHtml: string; gloss?: string | null; share?: number };
export type LexInfo = { count: number; tractates: number; vowels: 'same' | 'differs' | 'unknown'; sefariaForm?: string; contexts: LexContext[] };

async function fetchJSON<T>(url: string, ms = 20000): Promise<T | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

let infoP: Promise<Record<string, LexInfo>> | null = null;
export function lexInfo(): Promise<Record<string, LexInfo>> {
  if (!infoP) {
    infoP = (async () => {
      const fresh = await fetchJSON<{ updated: string; words: Record<string, LexInfo> }>(`${PREPARED_BASE}/lexicon.json`, 30000);
      if (fresh?.words) {
        await setJSON('prep:lexicon', fresh.words);
        return fresh.words;
      }
      return (await getJSON<Record<string, LexInfo>>('prep:lexicon')) ?? {};
    })();
  }
  return infoP;
}

// ---------- what the sources propose (filled by the comparison step; empty until then) ----------
export type SourceName = 'Sefaria' | 'Steinsaltz HE' | 'Jastrow' | 'ArtScroll' | 'Frank' | 'Aligner';
export const ALL_SOURCES: SourceName[] = ['Sefaria', 'Steinsaltz HE', 'Jastrow', 'ArtScroll', 'Frank'];
export type Proposal = {
  text: string;
  sources: SourceName[];
  ref?: string; // the passage where the source gives this meaning
  detail?: string; // e.g. "general sense" (a dictionary)
  he?: string; hlStart?: number; hlEnd?: number; enHtml?: string; // that passage (Sefaria), when known
  srcText?: string; // the source's own sentence there, with the meaning (private sources are fetched for the editor only)
  badges?: string[]; // how each source gives it: "Sefaria · context", "Jastrow · cites this page"…
  share?: number; // how often the word has this meaning in the Bavli (0–1), when known
};
export type LexSources = {
  agree: SourceName[]; // sources that give the Lexique's meaning
  same: Proposal[]; // other meanings for the same passage (choose one)
  other: Proposal[]; // meanings in other passages or general senses (keep any)
  checked: SourceName[]; // sources compared so far
  badges?: string[]; // agreeing sources as shown: "Sefaria ✓✓" (aligner confirms our reading), "· context" (from an explanation), "Jastrow · cites this page"
  families?: number; // independent families agreeing: Steinsaltz (Sefaria + Steinsaltz HE), ArtScroll, Frank, Jastrow
  oneFamily?: boolean; // only the Steinsaltz family confirms the Lexique's meaning
  share?: number; // how often the word has the main passage's meaning in the Bavli (0–1)
  warnings?: string[]; // spelling differences, aligner disagreement, Sefaria/Steinsaltz split…
};
let sourcesP: Promise<Record<string, LexSources>> | null = null;
export function lexSources(): Promise<Record<string, LexSources>> {
  if (!sourcesP) {
    sourcesP = (async () => {
      const fresh = await fetchJSON<{ words: Record<string, LexSources> }>(`${PREPARED_BASE}/lexicon-sources.json`);
      if (fresh?.words) {
        await setJSON('prep:lexicon-sources', fresh.words);
        return fresh.words;
      }
      return (await getJSON<Record<string, LexSources>>('prep:lexicon-sources')) ?? {};
    })();
  }
  return sourcesP;
}
// ---------- what each source says at the card's passage (badge panels) and places by meaning ("All places") ----------
// Built without AI from the last comparison run (scripts/lexicon-evidence.ts, scripts/frank_crops.py).
export type FrankCrop = { file: string; w: number; h: number; page: string; pw: number; ph: number; box: number[] };
export type LexPlace = { ref: string; he: string; hlStart: number; hlEnd: number; enHtml: string };
export type LexPlaces = { sampled: number; groups: { meaning: string; other: boolean; places: LexPlace[] }[] };
export type PlacesSummary = { group: number; meaning: string; count: number; tractates: number };
export type LexEvidence = {
  main: LexPlace; // the passage the sources were judged on
  agree: Partial<Record<SourceName, string>>; // each agreeing source's own words (its quote)
  same: Record<string, Partial<Record<SourceName, string>>>; // same passage, another meaning: text → source → quote
  stz?: { pair: { aramaic: string; hebrew: string | null } | null; explanation: string };
  art?: { ref: string; meaning: string; quote: string; crop?: { file: string; w: number; h: number } }; // crop: picture of the passage from the recording (public/data/crops/artscroll.json)
  jas?: { headword: string; senses: { n: number; text: string; cites: string[] }[]; sense: number; citesHere: boolean };
  frank?: { page: number; head: string; grammar: string | null; senses: { n: number; en: string; he?: string | null }[]; sense: number | null; crop?: FrankCrop }[];
  aligner?: { words: string[]; status: 'confirmed' | 'disagree' | 'unknown'; n: number; lower: number; reasons: string[] };
  places?: { sampled: number; main?: PlacesSummary; alt: Record<string, PlacesSummary> };
  dist?: { meaning: string; n: number; other: boolean }[]; // meanings among the sampled places
};
let evidenceP: Promise<Record<string, LexEvidence>> | null = null;
export function lexEvidence(): Promise<Record<string, LexEvidence>> {
  if (!evidenceP) {
    evidenceP = (async () => {
      const fresh = await fetchJSON<{ words: Record<string, LexEvidence> }>(`${PREPARED_BASE}/lexicon-evidence.json`, 30000);
      if (fresh?.words) {
        await setJSON('prep:lexicon-evidence', fresh.words);
        return fresh.words;
      }
      return (await getJSON<Record<string, LexEvidence>>('prep:lexicon-evidence')) ?? {};
    })();
  }
  return evidenceP;
}
/** the sampled places of a word, grouped by meaning (loaded when "All places" is opened) */
export async function lexPlaces(n: number): Promise<LexPlaces | null> {
  const key = `prep:lexicon-places:${n}`;
  const fresh = await fetchJSON<LexPlaces>(`${PREPARED_BASE}/lexicon-places/${n}.json`);
  if (fresh?.groups) {
    await setJSON(key, fresh);
    return fresh;
  }
  return getJSON<LexPlaces>(key);
}
export const preparedUrl = (file: string) => `${PREPARED_BASE}/${file}`;

/** Badge of a source: agrees (literal), partial (from the explanation: "· context"), different, or an alternate meaning. */
export type BadgeTone = 'agree' | 'partial' | 'differ' | 'alt';
export const badgeTone = (badge: string, where: 'agree' | 'same' | 'other'): BadgeTone =>
  where === 'other' ? 'alt' : where === 'same' ? 'differ' : /· context/.test(badge) ? 'partial' : 'agree';
export const badgeSource = (badge: string) => badge.replace(/ ✓✓$/, '').split(' · ')[0] as SourceName;

/** Sources differ (something to choose), all agree, or not compared yet. */
export function sourceState(src?: LexSources): 'differ' | 'agree' | 'none' {
  if (!src || !src.checked.length) return 'none';
  // "all sources agree" only when an independent family besides Steinsaltz confirms it
  return src.same.length || src.other.length || src.oneFamily || src.families === 0 ? 'differ' : 'agree';
}

// ---------- the editor's decisions ----------
export type LexDecision = {
  status: 'confirmed' | 'changed' | 'later';
  meaning?: string; // the main meaning chosen (changed: another source's or his own)
  from?: SourceName | 'own'; // where the chosen meaning comes from (changed)
  extras?: Proposal[]; // alternate meanings kept
  note?: string; // shown to learners as ⓘ on the card
  why?: string; // later: why it was held back
  checked: string; // the Lexique's English when decided
  date: string;
};
export type LexDecisions = Record<string, LexDecision>; // key: word number

const FILE = 'public/data/lexicon-reviews.json';
const RAW = `https://raw.githubusercontent.com/${REPO}/main/${FILE}`;
const API = `https://api.github.com/repos/${REPO}`;
type File = { updated: string; words: LexDecisions };

let decisions: LexDecisions = {};
let decP: Promise<LexDecisions> | null = null;
export function loadDecisions(force = false): Promise<LexDecisions> {
  if (!decP || force) {
    decP = (async () => {
      const f = (await fetchJSON<File>(`${RAW}?t=${Date.now()}`, 12000)) ?? (await fetchJSON<File>(`${PREPARED_BASE}/lexicon-reviews.json`, 12000));
      if (f?.words) {
        decisions = f.words;
        await setJSON('lexicon-reviews', decisions);
      } else decisions = (await getJSON<LexDecisions>('lexicon-reviews')) ?? {};
      return decisions;
    })();
  }
  return decP;
}
export const decisionsNow = () => decisions;

const toB64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
const fromB64 = (b: string) => decodeURIComponent(escape(atob(b.replace(/\s/g, ''))));
const headers = (token: string) => ({ Authorization: `Bearer ${token.trim()}`, Accept: 'application/vnd.github+json' });

/** Saves one decision in the repository (read just before writing, so two devices never erase each other's). */
export async function saveDecision(token: string, n: number, d: LexDecision | null): Promise<LexDecisions> {
  for (let attempt = 1; ; attempt++) {
    const get = await fetch(`${API}/contents/${FILE}?ref=main&t=${Date.now()}`, { headers: headers(token) });
    let sha: string | undefined;
    let file: File = { updated: '', words: {} };
    if (get.ok) {
      const j = (await get.json()) as { sha: string; content: string };
      sha = j.sha;
      try {
        file = JSON.parse(fromB64(j.content)) as File;
      } catch {
        file = { updated: '', words: {} };
      }
    } else if (get.status !== 404) throw new Error(`GitHub ${get.status} while reading the decisions`);
    if (d) file.words[n] = d;
    else delete file.words[n];
    file.updated = new Date().toISOString();
    const w = LEX_BY_N.get(n);
    const what = d ? (d.status === 'changed' ? `changed: ${d.meaning}` : d.status) : 'removed';
    const put = await fetch(`${API}/contents/${FILE}`, {
      method: 'PUT',
      headers: { ...headers(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `Lexique N° ${n} · ${w?.he ?? ''} · ${what}`, content: toB64(JSON.stringify(file, null, 1)), sha, branch: 'main' }),
    });
    if (put.ok) {
      decisions = file.words;
      await setJSON('lexicon-reviews', decisions);
      return decisions;
    }
    if ((put.status === 409 || put.status === 422) && attempt < 4) continue;
    throw new Error(`GitHub ${put.status} while saving${put.status === 401 || put.status === 403 ? ' (check the editor token)' : ''}`);
  }
}

/** Decided (confirmed or changed) — a decision made on an older English of the Lexique no longer counts. */
export const isDecided = (w: LexWord, d?: LexDecision) => !!d && d.status !== 'later' && d.checked === w.en;

// ---------- the review session of this device (pause / continue) ----------
export type LexFilters = { levels: number[]; series: number | null; status: string[]; order: 'num' | 'differ' };
export type LexSession = { ids: number[]; idx: number; filters: LexFilters; started: string };
export const getLexSession = () => getJSON<LexSession>('lexicon-session');
export const saveLexSession = (s: LexSession | null) => setJSON('lexicon-session', s);

// ---------- core vocabulary cards ----------
const SOURCE: Source = { heVersion: 'William Davidson Edition - Vocalized Aramaic', enVersion: 'William Davidson Edition - English', enLicense: 'CC-BY-NC' };

/** The card of a lexicon word for the core test: the verified meaning when decided, else the Lexique's. */
export function lexEntry(w: LexWord, info: LexInfo | undefined, d?: LexDecision): WordEntry | null {
  const c = info?.contexts[0];
  if (!c) return null;
  const changed = d && d.status === 'changed' && d.checked === w.en && !!d.meaning;
  const meaningEn = changed ? d!.meaning! : w.en;
  const extras = (d?.extras ?? []).map((x) => x.text);
  return {
    id: lexId(w.n),
    kind: 'master',
    he: c.he.slice(c.hlStart, c.hlEnd) || lexTerm(w),
    ref: c.ref,
    sentenceHe: c.he,
    hlStart: c.hlStart,
    hlEnd: c.hlEnd,
    sentenceEnHtml: c.enHtml,
    sentenceEn: c.enHtml.replace(/<[^>]+>/g, ''),
    meaningEn,
    meaningFr: changed ? '' : w.fr, // French is made only from the verified English
    sentenceFr: '',
    acceptedEn: [...variants(meaningEn), ...(changed ? variants(w.en) : []), ...extras],
    acceptedFr: changed ? [] : variants(w.fr),
    source: SOURCE,
    v: 4,
    ...(isDecided(w, d) ? { reviewed: 'right' as const } : {}),
    ...(extras.length ? { alsoEn: extras[0] } : {}),
    ...(d?.note ? { note: d.note } : {}),
  };
}

/** Normalized form of a word, to compare it with what the learner types or with a card. */
export const lexKey = (w: LexWord) => normWord(lexTerm(w));
