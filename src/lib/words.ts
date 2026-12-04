// Construction des fiches de mots : phrase Sefaria, sens anglais exact de Sefaria, traductions françaises.
import MOTS from '../data/gemara-mots.json';
import { findWord, Match, normWord, containsExact } from './hebrew';
import { getPage, getSegment, getSavedRef, saveRef, searchBavli, Page, Segment, Source } from './sefaria';
import { extractPageWords, findMeanings, verbatimIn } from './ai';
import { translateMany } from './translate';
import { getJSON, setJSON } from './storage';

export type MasterWord = { n: number; cat: string; he: string; fr: string; en: string };
export const MASTER: MasterWord[] = MOTS as MasterWord[];

export const masterId = (n: number) => `m:${n}`;
export const pageWordId = (pageRef: string, aramaic: string) => `p:${pageRef}:${normWord(aramaic)}`;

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
};

/** « Il demande / veut » → [« Il demande », « veut »] ; retire « ? », « … ». */
export function variants(s: string): string[] {
  return s
    .split('/')
    .map((x) => x.replace(/[?…]|\.\.\./g, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

export type Located = { segment: Segment; match: Match; source: Source };

/** Mots de la liste principale présents sur la page (première occurrence). */
export function masterOnPage(page: Page): Map<number, Located> {
  const found = new Map<number, Located>();
  for (const w of MASTER) {
    for (const seg of page.segments) {
      const m = findWord(seg.he, w.he);
      if (m) {
        found.set(w.n, { segment: seg, match: m, source: page.source });
        break;
      }
    }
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
  // Sens anglais manquants : Claude choisit, le code vérifie mot pour mot.
  const need = drafts.filter((d) => !d.meaningEn);
  if (need.length) {
    let found: Record<string, string | null> = {};
    try {
      found = await findMeanings(
        need.map((d) => ({ key: d.id, word: d.loc.segment.he.slice(d.loc.match.start, d.loc.match.end), segment: d.loc.segment })),
      );
    } catch {
      found = {};
    }
    for (const d of need) {
      d.meaningEn = found[d.id] ?? null;
      // Sinon : la réponse anglaise de la liste, si elle figure telle quelle dans Sefaria.
      if (!d.meaningEn) {
        for (const h of d.hint ?? []) {
          const v = verbatimIn(d.loc.segment.en, h, true);
          if (v) {
            d.meaningEn = v;
            break;
          }
        }
      }
    }
  }
  const ok = drafts.filter((d) => d.meaningEn);
  const texts: string[] = [];
  for (const d of ok) texts.push(d.meaningEn!, d.loc.segment.en);
  const fr = texts.length ? await translateMany(texts) : [];
  const entries = ok.map((d, i) => {
    const seg = d.loc.segment;
    const e: WordEntry = {
      id: d.id,
      kind: d.kind,
      he: seg.he.slice(d.loc.match.start, d.loc.match.end),
      ref: seg.ref,
      sentenceHe: seg.he,
      hlStart: d.loc.match.start,
      hlEnd: d.loc.match.end,
      sentenceEnHtml: seg.enHtml,
      sentenceEn: seg.en,
      meaningEn: d.meaningEn!,
      meaningFr: fr[2 * i],
      sentenceFr: fr[2 * i + 1],
      acceptedFr: d.acceptedFr,
      acceptedEn: d.acceptedEn,
      source: d.loc.source,
    };
    return e;
  });
  for (const e of entries) await setJSON(`entry:${pageRef}:${e.id}`, e);
  return entries;
}

export async function cachedEntry(pageRef: string, id: string): Promise<WordEntry | null> {
  return getJSON<WordEntry>(`entry:${pageRef}:${id}`);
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
      progress?.(`Recherche de « ${w.he} » dans Sefaria…`);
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
      progress?.('Sens anglais et traductions…');
      out.push(...(await finish(batch, page.ref)));
    }
  }
  return out.slice(0, count);
}

export async function loadPageWords(page: Page): Promise<{ id: string; aramaic: string; english: string; segIndex: number }[]> {
  const words = await extractPageWords(
    page.ref,
    page.segments,
    MASTER.map((w) => w.he),
  );
  return words.map((w) => ({ ...w, id: pageWordId(page.ref, w.aramaic) }));
}

export async function buildPageEntries(
  page: Page,
  picks: { id: string; aramaic: string; english: string; segIndex: number }[],
): Promise<WordEntry[]> {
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
  if (drafts.length) out.push(...(await finish(drafts, page.ref)));
  return out;
}

export { getPage };
