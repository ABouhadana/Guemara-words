// Lexique 500: the core vocabulary (replaces the 200-word list). The words, their English and their French are
// exactly those of the Lexique PDF (src/data/lexique-500.json). Places in the Bavli for each word are prepared once
// (scripts/lexicon.ts → public/data/lexicon.json); what each source proposes will be in lexicon-sources.json.
// The editor's decisions (verification screen) live in the repository, like the expert reviews of the cards.
import LEX from '../data/lexique-500.json';
import { getJSON, setJSON } from './storage';
import { PREPARED_BASE, variants } from './shared';
import { normWord } from './hebrew';
import { REPO } from './corrections';
import { reviewerName } from './settings';
import type { WordEntry } from './words';
import type { Source } from './sefaria';
import { altOf, type AltMeaning } from './meanings';
export { altOf, type AltMeaning } from './meanings';
import { hiddenCard, hiddenOther, isRav, loadStudentCards, studentNow, type StudentCard } from './studentCards';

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
export type LexContext = { ref: string; he: string; hlStart: number; hlEnd: number; enHtml: string; gloss?: string | null; share?: number; meaning?: string };
export type LexInfo = {
  count: number; tractates: number; vowels: 'same' | 'differs' | 'unknown'; sefariaForm?: string; contexts: LexContext[];
  gemaraForm?: string; // the Lexique word is not in the Bavli as written: the form the Gemara uses (owner, 2026-12-14)
  nuances?: { text: string; ref?: string }[]; // dictionary meanings that only reword the main meaning (shown with its note)
  fr?: LexFr; // French made in each meaning's Gemara sentence and checked (scripts/lexicon-fr.ts)
};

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

/** French of a word's meanings (by English text) and notes; `check` = the Lexique's French did not fit (proposal). */
export type LexFr = { main?: string; alt?: Record<string, string>; note?: Record<string, string>; nuance?: Record<string, string>; check?: { proposal: string; why?: string } };

let infoP: Promise<Record<string, LexInfo>> | null = null;
export function lexInfo(): Promise<Record<string, LexInfo>> {
  if (!infoP) {
    infoP = (async () => {
      await loadStudentCards();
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
  note?: string; // the editor's note on this meaning (shown to learners under it)
  own?: boolean; // a meaning the editor added himself ("Your meaning")
  fr?: string; // French, made when the meaning is kept
  form?: string; // the sentence has the word in another form (prefix, plural, verb form): that form
  searched?: boolean; // no Gemara sentence found with this meaning
  places?: number; // places in the Bavli where the word (in the forms searched) appears
  read?: number; // how many of them were read in context
  forms?: string[]; // forms of the word searched (deep pass)
  unread?: number; // places without any clue not read (very common words, owner decides)
  disputed?: string[]; // places where the two reads disagreed (to check)
  isNew?: boolean; // added after the card was reviewed: to review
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
// A picture page (whole page of the scan or of the recording) and where the entry / the quoted words are on it.
export type PicPage = { file: string; w: number; h: number; boxes?: number[][] }; // boxes: [x0, y0, x1, y1], 0-1 of the page
export type PicCrop = { file: string; w: number; h: number; pages: PicPage[] };
// Frank: the whole entry, from its headword to the next one (several columns or pages joined into one picture).
// see: its "SEE:" references (key null when no headword matched; crop: the target's own picture, one level only).
// redirect: an entry with no meaning of its own whose target was joined below it.
export type FrankCrop = PicCrop & { see: { label: string; key: string | null; crop?: PicCrop }[]; redirect?: { label: string; key: string; y: number } };
// ArtScroll: the section the word is in (joined across two screens when it runs over); marks: [page, x, y, w, h], 0-1.
export type ArtCrop = PicCrop & { marks: number[][] };
export type FullPlace = { ref: string; he: string; hlStart: number; hlEnd: number; enHtml: string };
export type LexPlace = { ref: string; he?: string; hlStart: number; hlEnd: number; enHtml?: string }; // he/enHtml absent in full lists: loaded when opened
export type LexPlaces = { sampled: number; groups: { meaning: string; other: boolean; places: LexPlace[] }[]; every?: boolean }; // every: every place in the Bavli was sorted
export type PlacesSummary = { group: number; meaning: string; count: number; tractates: number };
export type LexEvidence = {
  main: FullPlace; // the passage the sources were judged on
  agree: Partial<Record<SourceName, string>>; // each agreeing source's own words (its quote)
  same: Record<string, Partial<Record<SourceName, string>>>; // same passage, another meaning: text → source → quote
  stz?: { pair: { aramaic: string; hebrew: string | null } | null; explanation: string };
  art?: { ref: string; meaning: string; quote: string; crop?: ArtCrop }; // crop: picture of the section from the recording (public/data/crops/artscroll.json)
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

/** Core words found on each amud of the Bavli (scripts/core-on-daf.ts): { "Beitzah 14a": [N°, …] }. */
let onDafP: Promise<Record<string, number[]>> | null = null;
export function coreOnDaf(): Promise<Record<string, number[]>> {
  if (!onDafP) {
    onDafP = (async () => {
      const fresh = await fetchJSON<Record<string, number[]>>(`${PREPARED_BASE}/core-on-daf.json`);
      if (fresh) {
        await setJSON('prep:core-on-daf', fresh);
        return fresh;
      }
      return (await getJSON<Record<string, number[]>>('prep:core-on-daf')) ?? {};
    })();
  }
  return onDafP;
}

/** Badge of a source: agrees (literal), partial (from the explanation: "· context"), different, or an alternate meaning. */
export type BadgeTone = 'agree' | 'partial' | 'differ' | 'alt' | 'none'; // none: source not checked yet (grey ○)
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
  status: 'confirmed' | 'changed' | 'later' | 'draft'; // draft: not reviewed yet, notes or a doubt saved
  meaning?: string; // the main meaning chosen (changed: another source's or his own)
  from?: SourceName | 'own'; // where the chosen meaning comes from (changed)
  extras?: Proposal[]; // alternate meanings kept (at most 2, each with its sentence); kept = tested
  note?: string; // note for the card: shown to learners as ⓘ Note
  mainNote?: string; // note on the main meaning: shown under it
  mainFr?: string; // French of a changed main meaning
  extraNotes?: Record<string, string>; // notes on alternate meanings saved before the card is confirmed (by meaning)
  doubt?: boolean; // ⚑ the editor's doubt (never shown to learners; not a status)
  doubtWhy?: string;
  whyWrong?: string; // private: why the proposed meaning was wrong (to improve the method)
  why?: string; // (older) later: why it was held back
  checked: string; // the Lexique's English when decided
  date: string;
  by?: string; // reviewer name of the device that saved it (none before Dec 13, 2026)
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
export async function saveDecision(token: string, n: number, upd: LexDecision | null | ((old: LexDecision | undefined) => LexDecision | null)): Promise<LexDecisions> {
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
    const by = await reviewerName();
    const d0 = typeof upd === 'function' ? upd(file.words[n]) : upd;
    const d = d0 && by ? { ...d0, by } : d0;
    if (d) file.words[n] = d;
    else delete file.words[n];
    file.updated = new Date().toISOString();
    const w = LEX_BY_N.get(n);
    const what = d ? (d.status === 'changed' ? `changed: ${d.meaning}` : d.status === 'draft' ? 'note' : d.status) : 'removed';
    const put = await fetch(`${API}/contents/${FILE}`, {
      method: 'PUT',
      headers: { ...headers(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `Lexique N° ${n} · ${w?.he ?? ''} · ${what}${by ? ` by ${by}` : ''}`, content: toB64(JSON.stringify(file, null, 1)), sha, branch: 'main' }),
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
export type LexFilters = {
  levels: number[]; series: number | null; status: string[]; order: 'num' | 'differ';
  type?: 'all' | 'core' | 'daf'; tractate?: string | null; daf?: string | null;
};
/** ids: "lx:N" (Core word) or "dt:<card id>@<ref>" (daf term). */
export type LexSession = { ids: string[]; idx: number; filters: LexFilters; started: string };
export const getLexSession = async () => {
  const x = await getJSON<LexSession & { ids: (string | number)[] }>('lexicon-session');
  return x ? { ...x, ids: x.ids.map((i) => (typeof i === 'number' ? lexId(i) : i)) } : null; // older lists held N° only
};
export const saveLexSession = (s: LexSession | null) => setJSON('lexicon-session', s);

// ---------- core vocabulary cards ----------
const SOURCE: Source = { heVersion: 'William Davidson Edition - Vocalized Aramaic', enVersion: 'William Davidson Edition - English', enLicense: 'CC-BY-NC' };

/** The validated meanings of a word (main first), for matching the same word on a daf. */
export function validatedMeanings(w: LexWord, d?: LexDecision): string[] {
  if (!isDecided(w, d)) return [];
  const main = d!.status === 'changed' && d!.meaning ? d!.meaning : w.en;
  return [main, ...(d!.extras ?? []).map((x) => x.text)];
}

/**
 * The card of a lexicon word for the core test. Only words the editor has reviewed are given to learners (owner,
 * 2026-12-13): null otherwise. The confirmed meaning is the meaning; kept alternate meanings come with their sentence.
 */
export function lexEntry(w: LexWord, info: LexInfo | undefined, d?: LexDecision, reviewer = false): WordEntry | null { // reviewer: also what is hidden from students
  if (!reviewer && hiddenCard(w.n, d?.date)) return null; // until the Rav answers
  const by = d && isDecided(w, d) ? { by: d.by, date: d.date, ...(d.status === 'changed' ? { set: true, was: w.en } : {}) } : undefined;
  const fresh = studentNow(w.n, by);
  if (fresh !== undefined) return fresh && studentEntry(lexId(w.n), fresh, w.n);
  const c = info?.contexts[0];
  if (!c || !isDecided(w, d)) return null;
  const changed = d!.status === 'changed' && !!d!.meaning;
  const meaningEn = changed ? d!.meaning! : w.en;
  const F = info?.fr;
  const alts = (d!.extras ?? []).map(altOf).filter((x): x is AltMeaning => !!x && (reviewer || !hiddenOther(w.n, x.text, d!.date))) // no limit of 2 (item C2)
    .map((a) => ({ ...a, fr: a.fr || F?.alt?.[a.text], ...(a.note && F?.note?.[a.text] ? { noteFr: F.note[a.text] } : {}) }));
  const mainFr = changed ? d!.mainFr || F?.main || '' : d?.mainFr || w.fr; // reviewer may take the French check's suggestion
  const noteFr = mainNoteFrOf(d!.mainNote, info);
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
    meaningFr: mainFr,
    sentenceFr: '',
    acceptedEn: variants(meaningEn),
    acceptedFr: mainFr ? variants(mainFr) : [],
    source: SOURCE,
    v: 4,
    reviewed: 'right' as const,
    mark: 'reviewed',
    coreN: w.n,
    ...(isRav(by?.by) ? { rav: by } : {}),
    ...(sameMeaning(info!.contexts)),
    ...(alts.length ? { alts } : {}),
    // the card's own note is private to reviewers (owner, 2026-12-14): not passed to the Learn/Test cards
    ...(mainNoteOf(d!.mainNote, info) ? { mainNote: mainNoteOf(d!.mainNote, info) } : {}),
    ...(noteFr ? { mainNoteFr: noteFr } : {}),
  };
}

/** The other prepared places with exactly the meaning of the card's own sentence (a place of another meaning is never shown under it). */
function sameMeaning(list: LexContext[]): { examples?: WordEntry['examples'] } {
  const own = list[0];
  const same = list.filter((x, i) => !i || (!!own.meaning && x.meaning === own.meaning && !!x.he));
  return same.length > 1 ? { examples: same.map((x) => ({ ref: x.ref, he: x.he, hlStart: x.hlStart, hlEnd: x.hlEnd, enHtml: x.enHtml })) } : {};
}

/** A new card (after the new process) in the form every screen uses: Learn, Test, search. */
export function studentEntry(id: string, c: StudentCard, coreN?: number): WordEntry {
  const [m, ...others] = c.meanings;
  const x = m.sen[0];
  return {
    id, kind: 'master', he: c.he, lang: c.lang,
    ref: x.ref, sentenceHe: x.he, hlStart: x.hlStart, hlEnd: x.hlEnd, sentenceEnHtml: x.enHtml, sentenceEn: x.enHtml.replace(/<[^>]+>/g, ''), line: x.line,
    meaningEn: m.en, meaningFr: m.fr ?? '', sentenceFr: '', acceptedEn: variants(m.en), acceptedFr: m.fr ? variants(m.fr) : [],
    source: SOURCE, v: 4, reviewed: 'right', mark: 'reviewed', ...(coreN != null ? { coreN } : {}),
    examples: m.sen, mainNote: m.note, info: c.info, links: c.links, rav: c.rav, rashi: c.rashi, alsoWritten: c.also, abbr: c.abbr, daf: c.daf, frNotChecked: c.frNotChecked,
    ...(others.length ? { alts: others.map((a) => ({ text: a.en, fr: a.fr, note: a.note, ref: a.sen[0].ref, he: a.sen[0].he, hlStart: a.sen[0].hlStart, hlEnd: a.sen[0].hlEnd, enHtml: a.sen[0].enHtml, examples: a.sen })) } : {}),
  };
}

/** The same note in French (when every part has its French). */
function mainNoteFrOf(note: string | undefined, info: LexInfo | undefined): string {
  const F = info?.fr;
  if (note?.trim() && !F?.note?.['']) return '';
  const nu = info?.nuances ?? [];
  if (nu.some((x) => !F?.nuance?.[x.text])) return '';
  const also = nu.map((x) => (x.ref ? `${F!.nuance![x.text]} (${x.ref.replace(/:\d+$/, '')})` : F!.nuance![x.text])).join(' ; ');
  return [note?.trim() ? F!.note!['']: '', also && `Aussi : ${also}`].filter(Boolean).join(' · ');
}

/** The reviewer's note on the main meaning, plus the dictionary wordings that only reword it ("Also: behind"). */
function mainNoteOf(note: string | undefined, info: LexInfo | undefined): string {
  const also = (info?.nuances ?? []).map((x) => (x.ref ? `${x.text} (${x.ref.replace(/:\d+$/, '')})` : x.text)).join('; ');
  return [note?.trim(), also && `Also: ${also}`].filter(Boolean).join(' · ');
}

/** Normalized form of a word, to compare it with what the learner types or with a card. */
export const lexKey = (w: LexWord) => normWord(lexTerm(w));
