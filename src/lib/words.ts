// Construction des fiches de mots : phrase Sefaria, sens anglais exact de Sefaria, traductions françaises.
import MOTS from '../data/gemara-mots.json';
import { findWord, findInTexts, Match, normWord, containsExact } from './hebrew';
import { getPage, getSegment, getSavedRef, saveRef, searchBavli, Page, Segment, Source } from './sefaria';
import { askClaude, extractPageWords } from './ai';
import { buildEntries, Item, masterId, pageWordId, PageWord, termKey, variants } from './shared';
import { translateHtmlMany, translateMany } from './translate';
import { getJSON, setJSON } from './storage';

export type MasterWord = { n: number; cat: string; he: string; fr: string; en: string };
export const MASTER: MasterWord[] = MOTS as MasterWord[];

export { masterId, pageWordId, variants };

export type WordEntry = {
  id: string;
  kind: 'master' | 'page';
  he: string; // mot tel qu'il apparaît dans la phrase (vocalisé)
  ref: string; // référence Sefaria du segment
  sentenceHe: string;
  hlStart: number;
  hlEnd: number;
  sentenceEnHtml: string;
  sentenceEn: string;
  meaningEn: string; // mots exacts de la traduction Sefaria
  meaningFr: string; // traduction automatique de meaningEn
  sentenceFr: string; // traduction automatique de sentenceEn
  acceptedFr: string[]; // réponses acceptées en plus (gemara-mots.json, non affichées)
  acceptedEn: string[];
  source: Source;
  v?: number; // version des règles de surlignage et de sens (2 = occurrence exacte, 3 = + phrase courte)
  phraseStart?: number; // phrase courte (positions dans sentenceHe)
  phraseEnd?: number;
  phraseEn?: string; // (ancien) texte anglais de la phrase courte
  phraseFr?: string; // (ancien)
  phraseEnHtml?: string; // anglais exact de Sefaria pour la phrase courte : gras conservé, expression dans <mark>
  phraseFrHtml?: string; // traduction automatique de phraseEnHtml, mêmes balises
  sentenceFrHtml?: string; // traduction automatique de la section, gras conservé
  warn?: ('ctx' | 'literal' | 'lexicon' | 'phrase' | 'partial' | 'wide' | 'two')[];
  alsoEn?: string; // usual meaning elsewhere in the Talmud, when it differs from the meaning here
  alsoFr?: string;
  alsoN?: [number, number]; // places that use it, of the places checked
  altEn?: string; // second possible meaning here (warn 'two')
  altFr?: string;
  jastrow?: boolean; // meaning here confirmed by Jastrow's dictionary
  corrected?: boolean; // meaning replaced by the expert review
  reviewed?: 'right' | 'close' | 'wrong'; // expert review (authoritative for every user)
  sefariaEn?: string; // the app's meaning (from Sefaria) when the expert replaced it
  // page terms: chosen by the subjects of the daf
  level?: 1 | 2 | 3; // 1 = essential to follow the sugya, 2 = important, 3 = secondary (incl. general phrasing)
  sugya?: number; // order of the sugya on the daf
  topic?: string; // topic of that sugya (English)
  role?: string; // action, object, distinction, concept, phrasing
  rank?: number; // 1 = most important term of the daf
  countTractate?: number; // occurrences in the tractate (Sefaria export)
  countTalmud?: number; // occurrences in the whole Bavli
  key?: string; // same term on other pages
  lang?: 'ar' | 'he' | 'both'; // page terms: Aramaic, Hebrew or both
  note?: string; // the editor's note for the card, shown as ⓘ Note next to the word
  mainNote?: string; // the editor's note on the main meaning, shown under it
  mainNoteFr?: string; // the same in French
  alts?: import('./meanings').AltMeaning[]; // other meanings kept by the editor (each tested in its own sentence)
  mark?: 'reviewed' | 'unreviewed'; // daf terms: shown to learners as ✓ Reviewed / Not yet reviewed
  via?: string; // validated elsewhere: "Core N° 105" or "Beitzah 14a"
  coreN?: number; // the Core word (Lexique N°) this card is, or matches on the daf
  abbr?: string; // abbreviation of the word (מ״ט), shown in a quiet line under the word
  alsoWritten?: string; // another spelling, shown in the same quiet line
  // the student's card of 29 Dec 2026 (src/components/StudentCard.tsx)
  examples?: import('./studentCards').StudentSentence[]; // every sentence of this meaning, the card's own sentence first
  info?: import('../components/MoreSheet').MoreLine[]; // the lines behind the i
  links?: import('./studentCards').StudentLink[]; // linked cards
  rav?: import('./studentCards').RavMark; // R. Jessurun confirmed or set this meaning
  line?: string; // "In the context of this phrase: …"
  daf?: string; // the daf this card is learned on
  rashi?: boolean; // used mostly in Rashi and Tosafot
  frNotChecked?: boolean; // its French was never checked: not shown
};

export type Located = { segment: Segment; match: Match; source: Source };

/** Mots de la liste principale présents sur la page (première occurrence). */
export function masterOnPage(page: Page): Map<number, Located> {
  const found = new Map<number, Located>();
  const texts = page.segments.map((seg) => seg.he);
  for (const w of MASTER) {
    const hit = findInTexts(texts, w.he); // d'abord le mot seul, sinon avec préfixe
    if (hit) found.set(w.n, { segment: page.segments[hit.index], match: hit.match, source: page.source });
  }
  return found;
}

/** Phrase pour un mot de la liste : d'abord sur la page, sinon recherche Sefaria dans le Bavli. */
export async function locateMaster(w: MasterWord, page: Page, onPage: Map<number, Located>): Promise<Located | null> {
  const here = onPage.get(w.n);
  if (here) return here;
  const id = masterId(w.n);
  const saved = await getSavedRef(id);
  if (saved) {
    const seg = await getSegment(saved);
    const m = findWord(seg.he, w.he);
    if (m) return { segment: seg, match: m, source: seg.source };
  }
  const refs = await searchBavli(w.he.trim());
  for (const ref of refs.slice(0, 3)) {
    const seg = await getSegment(ref);
    const m = findWord(seg.he, w.he);
    if (m && seg.en) {
      await saveRef(id, ref);
      return { segment: seg, match: m, source: seg.source };
    }
  }
  return null;
}

type Draft = {
  id: string;
  kind: 'master' | 'page';
  loc: Located;
  meaningEn: string | null;
  acceptedFr: string[];
  acceptedEn: string[];
  hint?: string[];
};

async function finish(drafts: Draft[], pageRef: string): Promise<WordEntry[]> {
  // Sens exact de l'occurrence et phrase courte (Claude choisit, le code vérifie mot pour mot), puis traductions liées.
  const items: Item[] = drafts.map((d) => ({
    id: d.id,
    kind: d.kind,
    seg: d.loc.segment,
    match: d.loc.match,
    source: d.loc.source,
    hint: d.hint ?? (d.meaningEn ? [d.meaningEn] : []),
    hintIsLexicon: d.kind === 'master',
    acceptedFr: d.acceptedFr,
    acceptedEn: d.acceptedEn,
  }));
  // French is optional: without a translation key the cards are built in English only.
  const noFr = (t: string[]) => t.map(() => '');
  const entries = await buildEntries(items, {
    ask: askClaude,
    tr: (t) => translateMany(t).catch(() => noFr(t)),
    trHtml: (t) => translateHtmlMany(t).catch(() => noFr(t)),
  });
  for (const e of entries) await setJSON(`entry:${pageRef}:${e.id}`, e);
  return entries;
}

/** Fiche gardée sur l'appareil ; les fiches d’avant la version 4 sont refaites. */
export async function cachedEntry(pageRef: string, id: string): Promise<WordEntry | null> {
  const e = await getJSON<WordEntry>(`entry:${pageRef}:${id}`);
  return e && (e.v ?? 0) >= 4 ? e : null;
}

/**
 * Prépare jusqu'à `count` fiches de la liste principale, dans l'ordre des candidats.
 * Un mot introuvable (ou sans sens vérifiable) est remplacé par le suivant.
 */
export async function buildMasterEntries(
  candidates: number[],
  count: number,
  page: Page,
  onPage: Map<number, Located>,
  progress?: (msg: string) => void,
  global: Record<string, WordEntry> = {},
): Promise<WordEntry[]> {
  const out: WordEntry[] = [];
  let i = 0;
  while (out.length < count && i < candidates.length && i < count + 12) {
    const batch: Draft[] = [];
    while (batch.length + out.length < count && i < candidates.length) {
      const n = candidates[i++];
      const w = MASTER.find((x) => x.n === n)!;
      const cached = await cachedEntry(page.ref, masterId(n));
      if (cached) {
        out.push(cached);
        continue;
      }
      // absent de la page : fiche générale préparée à l'avance (aucun appel)
      if (!onPage.has(n) && global[String(n)]) {
        out.push(global[String(n)]);
        continue;
      }
      progress?.(`Searching Sefaria for ${w.he}…`);
      let loc: Located | null = null;
      try {
        loc = await locateMaster(w, page, onPage);
      } catch {
        loc = null;
      }
      if (!loc) continue;
      batch.push({
        id: masterId(n),
        kind: 'master',
        loc,
        meaningEn: null,
        acceptedFr: variants(w.fr),
        acceptedEn: variants(w.en),
        hint: variants(w.en),
      });
    }
    if (batch.length) {
      progress?.('English meanings and translations…');
      out.push(...(await finish(batch, page.ref)));
    }
  }
  return out.slice(0, count);
}

export type PagePick = PageWord & { id: string; rank: number };

/** Key terms of the page, ranked: level first, then (live, without counts) the order Claude gave. */
export async function loadPageWords(page: Page): Promise<PagePick[]> {
  const words = await extractPageWords(
    page.ref,
    page.segments,
    MASTER.map((w) => w.he),
  );
  return words
    .map((w, i) => ({ ...w, i }))
    .sort((a, b) => (a.level ?? 3) - (b.level ?? 3) || a.i - b.i)
    .map(({ i, ...w }, k) => ({ ...w, id: pageWordId(page.ref, w.aramaic), rank: k + 1 }));
}

export async function buildPageEntries(page: Page, picks: PagePick[]): Promise<WordEntry[]> {
  const out: WordEntry[] = [];
  const drafts: Draft[] = [];
  for (const p of picks) {
    const cached = await cachedEntry(page.ref, p.id);
    if (cached) {
      out.push(cached);
      continue;
    }
    const seg = page.segments[p.segIndex];
    const m = seg && containsExact(seg.he, p.aramaic);
    if (!m) continue;
    drafts.push({ id: p.id, kind: 'page', loc: { segment: seg, match: m, source: page.source }, meaningEn: p.english, acceptedFr: [], acceptedEn: [] });
  }
  if (drafts.length) {
    const meta = new Map(picks.map((p) => [p.id, p]));
    for (const e of await finish(drafts, page.ref)) {
      const p = meta.get(e.id)!;
      out.push({ ...e, level: p.level, sugya: p.sugya, topic: p.topic, role: p.role, lang: p.lang, rank: p.rank, key: termKey(p.aramaic) });
    }
  }
  return out;
}

export { getPage };
