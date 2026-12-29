// One edit card for every word (Idea C, decisions of 2026-12-13): a Core word (Lexique, saved in
// lexicon-reviews.json) or a daf term (saved in corrections.json). This module reads either record the same way,
// saves the editor's choices, and decides what learners see on a daf term (validated here, validated elsewhere,
// or Sefaria's meaning, not yet reviewed).
import { normWord } from './hebrew';
import { normFr } from './grading';
import {
  LEXICON, LEX_BY_N, LexDecision, LexDecisions, Proposal, SourceName, isDecided, lexId, lexTerm, saveDecision, validatedMeanings,
} from './lexicon';
import { ReviewEntry, Reviews, applyReview, reviewKey, saveReview, stillValid } from './corrections';
import { preparedIndex, preparedPage } from './prepared';
import { isRav } from './settings';
import type { WordEntry } from './words';

/** What is being edited. */
export type Target = { kind: 'core'; n: number } | { kind: 'daf'; e: WordEntry };
export const targetId = (t: Target) => (t.kind === 'core' ? lexId(t.n) : `dt:${reviewKey(t.e)}`);

/** The editor's record of a card, the same for both kinds. */
export type EditRecord = {
  reviewed: boolean; // Confirm was pressed (and still applies)
  outdated: boolean; // reviewed before the proposed meaning changed
  date?: string;
  by?: string; // reviewer name
  proposed: string; // the meaning first proposed (Lexique's or Sefaria's)
  chosen?: string; // the main meaning confirmed
  from?: SourceName | 'own';
  extras: Proposal[];
  note?: string; // note for the card (learners: ⓘ Note)
  mainNote?: string;
  extraNotes: Record<string, string>;
  doubt: boolean;
  doubtWhy?: string;
  whyWrong?: string;
  mainFr?: string; // French chosen for the main meaning (e.g. the French check's suggestion)
};

export function readRecord(t: Target, decisions: LexDecisions, reviews: Reviews): EditRecord {
  if (t.kind === 'core') {
    const w = LEX_BY_N.get(t.n)!;
    const d = decisions[t.n];
    const reviewed = isDecided(w, d);
    const extraNotes = { ...(d?.extraNotes ?? {}) };
    for (const x of d?.extras ?? []) if (x.note && !(x.text in extraNotes)) extraNotes[x.text] = x.note;
    return {
      reviewed,
      outdated: !!d && (d.status === 'confirmed' || d.status === 'changed') && d.checked !== w.en,
      date: reviewed ? d!.date : undefined,
      by: reviewed ? d!.by : undefined,
      proposed: w.en,
      chosen: reviewed ? (d!.status === 'changed' && d!.meaning ? d!.meaning : w.en) : undefined,
      from: reviewed ? d!.from : undefined,
      extras: reviewed ? d!.extras ?? [] : [],
      note: d?.note, mainNote: d?.mainNote, extraNotes,
      doubt: !!d?.doubt || d?.status === 'later', doubtWhy: d?.doubtWhy ?? d?.why, whyWrong: d?.whyWrong, mainFr: d?.mainFr,
    };
  }
  const r = reviews[reviewKey(t.e)];
  const reviewed = stillValid(t.e, r);
  const extraNotes = { ...(r?.extraNotes ?? {}) };
  for (const x of r?.extras ?? []) if (x.note && !(x.text in extraNotes)) extraNotes[x.text] = x.note;
  return {
    reviewed,
    outdated: !!r && r.verdict !== 'draft' && !reviewed,
    date: reviewed ? r!.date : undefined,
    by: reviewed ? r!.by : undefined,
    proposed: t.e.meaningEn,
    chosen: reviewed ? (r!.meaning && r!.verdict !== 'right' ? r!.meaning : t.e.meaningEn) : undefined,
    from: reviewed && r!.meaning && r!.verdict !== 'right' ? 'own' : undefined,
    extras: reviewed ? r!.extras ?? [] : [],
    note: r?.note, mainNote: r?.mainNote, extraNotes,
    doubt: !!r?.doubt, doubtWhy: r?.doubtWhy, whyWrong: r?.whyWrong,
  };
}

/** Notes and the doubt flag: saved at once, without changing whether the card is reviewed. */
export type NotesPatch = { note?: string; mainNote?: string; extraNotes?: Record<string, string>; doubt?: boolean; doubtWhy?: string };

const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;
const today = () => new Date().toISOString();

export async function saveNotes(token: string, t: Target, patch: NotesPatch): Promise<{ decisions?: LexDecisions; reviews?: Reviews }> {
  const apply = <R extends { note?: string; mainNote?: string; extraNotes?: Record<string, string>; doubt?: boolean; doubtWhy?: string; extras?: Proposal[] }>(r: R): R => {
    const x = { ...r, ...patch };
    // a note on a kept meaning goes on the meaning itself too
    if (patch.extraNotes && x.extras) x.extras = x.extras.map((p) => (p.text in patch.extraNotes! ? clean({ ...p, note: patch.extraNotes![p.text] || undefined }) : p));
    if (x.extraNotes) x.extraNotes = clean(x.extraNotes);
    if (!x.doubt) delete x.doubtWhy;
    return clean(x);
  };
  if (t.kind === 'core') {
    const w = LEX_BY_N.get(t.n)!;
    return { decisions: await saveDecision(token, t.n, (old) => apply(old ?? ({ status: 'draft', checked: w.en, date: today() } as LexDecision))) };
  }
  const e = t.e;
  return { reviews: await saveReview(token, reviewKey(e), (old) => apply(old ?? ({ verdict: 'draft', checked: e.meaningEn, he: e.he, ref: e.ref, date: today().slice(0, 10) } as ReviewEntry))) };
}

/** Confirm: the card is reviewed with everything on it. */
export type Confirmation = {
  chosen: string; from?: SourceName | 'own'; extras: Proposal[]; note?: string; mainNote?: string; whyWrong?: string; mainFr?: string;
  doubt: boolean; doubtWhy?: string;
};

export async function confirmCard(token: string, t: Target, c: Confirmation): Promise<{ decisions?: LexDecisions; reviews?: Reviews }> {
  const extras = c.extras.map((p) => clean({ ...p }));
  if (t.kind === 'core') {
    const w = LEX_BY_N.get(t.n)!;
    const same = c.chosen === w.en;
    const d: LexDecision = clean({
      status: same ? 'confirmed' : 'changed',
      ...(same ? { mainFr: c.mainFr } : { meaning: c.chosen, from: c.from ?? 'own', mainFr: c.mainFr }),
      extras: extras.length ? extras : undefined,
      note: c.note, mainNote: c.mainNote, whyWrong: same ? undefined : c.whyWrong,
      doubt: c.doubt || undefined, doubtWhy: c.doubt ? c.doubtWhy : undefined,
      checked: w.en, date: today(),
    }) as LexDecision;
    return { decisions: await saveDecision(token, t.n, d) };
  }
  const e = t.e;
  const same = c.chosen === e.meaningEn;
  const r: ReviewEntry = clean({
    verdict: same ? 'right' : 'wrong',
    ...(same ? {} : { meaning: c.chosen, mainFr: c.mainFr }),
    extras: extras.length ? extras : undefined,
    note: c.note, mainNote: c.mainNote, whyWrong: same ? undefined : c.whyWrong,
    doubt: c.doubt || undefined, doubtWhy: c.doubt ? c.doubtWhy : undefined,
    checked: e.meaningEn, he: e.he, ref: e.ref, date: today().slice(0, 10),
  }) as ReviewEntry;
  return { reviews: await saveReview(token, reviewKey(e), r) };
}

// ---------- daf terms: the catalog (every prepared daf) ----------
export type DafTerm = { key: string; e: WordEntry; page: string };
let catalogP: Promise<DafTerm[]> | null = null;
/** Every daf term of every prepared page (loaded once; each page is cached on the device). */
export function dafCatalog(): Promise<DafTerm[]> {
  if (!catalogP) {
    catalogP = (async () => {
      const pages = [...(await preparedIndex())].sort(pageOrder);
      const out: DafTerm[] = [];
      for (let i = 0; i < pages.length; i += 8) {
        const got = await Promise.all(pages.slice(i, i + 8).map((p) => preparedPage(p).catch(() => null)));
        got.forEach((pp, j) => pp?.page.forEach((e) => out.push({ key: reviewKey(e), e, page: pages[i + j] })));
      }
      return out;
    })();
  }
  return catalogP;
}
/** Beitzah 2a < Beitzah 2b < Beitzah 10a (not alphabetical). */
export function pageOrder(a: string, b: string): number {
  const pa = a.match(/^(.*) (\d+)([ab])$/);
  const pb = b.match(/^(.*) (\d+)([ab])$/);
  if (!pa || !pb) return a.localeCompare(b);
  return pa[1].localeCompare(pb[1]) || Number(pa[2]) - Number(pb[2]) || pa[3].localeCompare(pb[3]);
}
export const pageOfRef = (ref: string) => ref.replace(/:\d+$/, '');

// ---------- daf terms: what learners see ----------
const sameMeaning = (a: string, b: string) => {
  const x = normFr(a);
  const y = normFr(b);
  return !!x && x === y;
};

/** Validated meanings by word (normalized letters), from Core and from reviewed daf terms. */
export type Validated = Map<string, { meanings: string[]; via: string; coreN?: number; rav?: boolean }[]>;
export function validatedIndex(decisions: LexDecisions, reviews: Reviews): Validated {
  const idx: Validated = new Map();
  const add = (k: string, v: { meanings: string[]; via: string; coreN?: number; rav?: boolean }) => {
    if (!k || !v.meanings.length) return;
    idx.set(k, [...(idx.get(k) ?? []), v]);
  };
  for (const w of LEXICON) add(normWord(lexTerm(w)), { meanings: validatedMeanings(w, decisions[w.n]), via: `Core N° ${w.n}`, coreN: w.n, rav: isRav(decisions[w.n]?.by) });
  for (const [key, r] of Object.entries(reviews)) {
    if (r.verdict === 'draft' || !r.he) continue;
    const ref = key.split('@')[1] ?? r.ref;
    add(normWord(r.he), { meanings: [r.verdict === 'right' || !r.meaning ? r.checked : r.meaning, ...(r.extras ?? []).map((x) => x.text)], via: pageOfRef(ref), rav: isRav(r.by) });
  }
  return idx;
}

/**
 * The card learners get for a daf term (owner, 2026-12-13), in this order:
 * 1. reviewed on this daf → the editor's meaning, ✓ Reviewed;
 * 2. the same word validated elsewhere (Core or another daf) and Sefaria's meaning here is one of its validated
 *    meanings → that meaning, ✓ Reviewed ("via");
 * 3. (after the daf-term comparison run) all sources agree → not yet available;
 * 4. otherwise Sefaria's meaning here, Not yet reviewed. When unsure, the lower step.
 */
export function dafView(e: WordEntry, reviews: Reviews, validated: Validated): WordEntry {
  const r = reviews[reviewKey(e)];
  if (stillValid(e, r)) return applyReview(e, r);
  const here = pageOfRef(e.ref);
  for (const v of validated.get(normWord(e.he)) ?? []) {
    if (v.via === here) continue;
    const m = v.meanings.find((x) => sameMeaning(x, e.meaningEn));
    if (m) return { ...e, meaningEn: m, sefariaEn: e.meaningEn, mark: 'reviewed', via: v.via, ...(v.rav ? { rav: {} } : {}), ...(v.coreN ? { coreN: v.coreN } : {}) };
  }
  return { ...e, mark: 'unreviewed' };
}

/** For the review lists: a daf term validated elsewhere (step 2) needs no review. */
export function viaOf(e: WordEntry, validated: Validated): string | null {
  const v = dafView(e, {}, validated);
  return v.via ?? null;
}
