// Logique commune à l'app et au script de préparation (aucune dépendance React Native).
import { containsExact, decodeEntities, findWord, Match, normWord } from './hebrew';
import type { WordEntry } from './words';
import type { Source } from './sefaria';

export type Seg = { ref: string; he: string; enHtml: string; en: string };

const ws = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Retrouve `phrase` mot pour mot dans l'anglais de Sefaria. Renvoie le texte exact de Sefaria ou null. */
export function verbatimIn(english: string, phrase: string, ignoreCase = false): string | null {
  const e = ws(english);
  const p = ws(phrase).replace(/^[\s,.;:?!]+|[\s,.;:?!]+$/g, '');
  if (!p) return null;
  const idx = ignoreCase ? e.toLowerCase().indexOf(p.toLowerCase()) : e.indexOf(p);
  return idx < 0 ? null : e.slice(idx, idx + p.length);
}

/** Lit le tableau JSON de la réponse ; si un élément est mal formé, on garde les autres. */
export function parseJSONArray<T>(text: string): T[] {
  const a = text.indexOf('[');
  const b = text.lastIndexOf(']');
  if (a >= 0 && b > a) {
    try {
      const v = JSON.parse(text.slice(a, b + 1));
      if (Array.isArray(v)) return v;
    } catch {
      // on passe à la lecture élément par élément
    }
  }
  const out: T[] = [];
  for (const m of text.match(/\{[^{}]*\}/g) ?? []) {
    try {
      out.push(JSON.parse(m) as T);
    } catch {
      // élément illisible : ignoré
    }
  }
  return out;
}

// ---------- phrase courte autour de l'expression ----------
const PUNCT = /[,.?!:;–—׃]/;
const wordsIn = (t: string) => t.split(/\s+/).filter(Boolean).length;

/**
 * Phrase courte tirée du texte de Sefaria : la proposition qui contient l'expression,
 * découpée à la ponctuation (, . ? : —), élargie si elle a moins de `min` mots,
 * raccourcie autour de l'expression si elle en a plus de `max`. Positions dans `he`.
 */
export function shortPhrase(he: string, start: number, end: number, min = 4, max = 14): { start: number; end: number } {
  const back = (i: number) => { let a = i; while (a > 0 && !PUNCT.test(he[a - 1])) a--; return a; };
  const fwd = (i: number) => { let b = i; while (b < he.length && !PUNCT.test(he[b])) b++; return b < he.length ? b + 1 : b; };
  let a = back(start);
  let b = fwd(end);
  while (wordsIn(he.slice(a, b)) < min && (a > 0 || b < he.length)) {
    if (a > 0) a = back(a - 1);
    else b = fwd(b);
  }
  if (wordsIn(he.slice(a, b)) > max) {
    const side = Math.max(2, Math.floor((max - wordsIn(he.slice(start, end))) / 2));
    let a2 = start;
    for (let k = 0; k < side && a2 > a; k++) { a2 = he.lastIndexOf(' ', a2 - 2) + 1; if (a2 <= a) { a2 = a; break; } }
    let b2 = end;
    for (let k = 0; k < side && b2 < b; k++) { const n = he.indexOf(' ', b2 + 1); b2 = n < 0 || n > b ? b : n; }
    a = Math.max(a, a2);
    b = Math.min(b, b2);
  }
  while (a < start && he[a] === ' ') a++;
  while (b > end && he[b - 1] === ' ') b--;
  return { start: a, end: b };
}

// ---------- texte anglais de Sefaria avec son gras ----------
export type RichChar = { c: string; b: boolean };

/** Texte de Sefaria caractère par caractère, avec l'information « en gras » (traduction littérale). */
export function richText(html: string): RichChar[] {
  const cleaned = html
    .replace(/<sup[^>]*>.*?<\/sup>\s*<i class="footnote">.*?<\/i>/g, '')
    .replace(/<i class="footnote">.*?<\/i>/g, '')
    .replace(/<br\s*\/?>/g, ' ');
  const raw: RichChar[] = [];
  let bold = 0;
  const re = /<(\/?)([a-zA-Z]+)[^>]*>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cleaned))) {
    if (m[2]) {
      const t = m[2].toLowerCase();
      if (t === 'b' || t === 'strong') bold = Math.max(0, bold + (m[1] ? -1 : 1));
    } else {
      for (const c of decodeEntities(m[3])) raw.push({ c, b: bold > 0 });
    }
  }
  const out: RichChar[] = [];
  for (const x of raw) {
    if (/\s/.test(x.c)) {
      if (!out.length || out[out.length - 1].c === ' ') continue;
      out.push({ c: ' ', b: x.b });
    } else out.push(x);
  }
  while (out.length && out[out.length - 1].c === ' ') out.pop();
  return out;
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Fragment HTML d'un passage : gras de Sefaria conservé, expression entourée de <mark>. */
export function renderRich(chars: RichChar[], start: number, end: number, mark?: { start: number; end: number } | { start: number; end: number }[]): string {
  const runs = (a: number, z: number) => {
    let h = '';
    let i = a;
    while (i < z) {
      const b = chars[i].b;
      let j = i;
      let t = '';
      while (j < z && chars[j].b === b) t += chars[j++].c;
      h += b ? `<b>${esc(t)}</b>` : esc(t);
      i = j;
    }
    return h;
  };
  if (!mark) return runs(start, end);
  let h = '';
  let pos = start;
  for (const m of (Array.isArray(mark) ? mark : [mark]).slice().sort((a, b) => a.start - b.start)) {
    h += runs(pos, m.start) + '<mark>' + runs(m.start, m.end) + '</mark>';
    pos = m.end;
  }
  return h + runs(pos, end);
}

/** Garde seulement le gras (retire notes et autres balises) avant traduction. */
export function boldOnlyHtml(html: string): string {
  return renderRich(richText(html), 0, richText(html).length);
}

/** Texte d'un fragment HTML (pour lire la traduction de l'expression marquée). */
export function htmlText(h: string): string {
  return decodeEntities(h.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

// ---------- sens d'une occurrence précise et traduction de la phrase courte ----------
/** Une occurrence précise : `start`/`end` délimitent le mot surligné dans `segment.he`. */
export type MeaningItem = { word: string; segment: Seg; start: number; end: number };

/** Phrase araméenne où l'occurrence voulue est entourée de ⟦ ⟧. */
export function markOccurrence(he: string, start: number, end: number): string {
  return `${he.slice(0, start)}⟦${he.slice(start, end)}⟧${he.slice(end)}`;
}

/** Bold pieces of Sefaria's English, numbered: ⟨1⟩What is⟨/1⟩ the practical ⟨2⟩difference between⟨/2⟩… */
export type Run = { n: number; start: number; end: number };
export function boldRuns(chars: RichChar[]): Run[] {
  const runs: Run[] = [];
  for (let i = 0; i < chars.length; ) {
    if (!chars[i].b) { i++; continue; }
    let j = i;
    while (j < chars.length && chars[j].b) j++;
    let a = i;
    let z = j;
    while (a < z && chars[a].c === ' ') a++;
    while (z > a && chars[z - 1].c === ' ') z--;
    if (z > a) runs.push({ n: runs.length + 1, start: a, end: z });
    i = j;
  }
  return runs;
}
export function numberedRuns(chars: RichChar[], runs: Run[]): string {
  let out = '';
  let pos = 0;
  for (const r of runs) {
    out += chars.slice(pos, r.start).map((c) => c.c).join('') + `⟨${r.n}⟩` + chars.slice(r.start, r.end).map((c) => c.c).join('') + `⟨/${r.n}⟩`;
    pos = r.end;
  }
  return out + chars.slice(pos).map((c) => c.c).join('');
}

/** Words of the short Aramaic phrase, and which of them are the expression studied. */
export function phraseWords(he: string, start: number, end: number): { words: string[]; target: number[] } {
  const p = shortPhrase(he, start, end);
  const words: string[] = [];
  const target: number[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  const text = he.slice(p.start, p.end);
  while ((m = re.exec(text))) {
    const a = p.start + m.index;
    const z = a + m[0].length;
    if (a < end && z > start) target.push(words.length);
    words.push(m[0]);
  }
  return { words, target };
}

export function meaningPrompt(items: MeaningItem[]): string {
  const refs: string[] = [];
  const segs: { s: number; english: string }[] = [];
  const data = items.map((r, i) => {
    let k = refs.indexOf(r.segment.ref);
    if (k < 0) {
      refs.push(r.segment.ref);
      k = refs.length - 1;
      const chars = richText(r.segment.enHtml);
      segs.push({ s: k, english: numberedRuns(chars, boldRuns(chars)) });
    }
    const p = shortPhrase(r.segment.he, r.start, r.end);
    const pw = phraseWords(r.segment.he, r.start, r.end);
    return {
      i,
      s: k,
      aramaic_expression: r.segment.he.slice(r.start, r.end),
      aramaic_phrase: markOccurrence(r.segment.he.slice(p.start, p.end), r.start - p.start, r.end - p.start),
      aramaic_words: pw.words.map((w, j) => `${j}:${w}`).join(' '),
      expression_words: pw.target,
    };
  });
  return `You help a student learn the Aramaic vocabulary of the Gemara.
Each item has a short Aramaic phrase (Talmud Bavli, Sefaria) in which one expression is marked with ⟦ ⟧, its words numbered in "aramaic_words", and the numbers of the expression's words in "expression_words". "s" points to Sefaria's English (William Davidson / Steinsaltz) of the whole section: the literal translation is in bold, and each bold piece is numbered ⟨n⟩…⟨/n⟩; the plain text between bold pieces is Steinsaltz's explanation.

For each item give:
- "align": for EVERY word of "aramaic_words", the numbers of the bold pieces that translate it: [{"w": 0, "r": [3]}, …]. Use "r": [] if no bold piece translates that word (only the explanation does). When one bold piece translates several Aramaic words (e.g. "But didn't you say" for וְהָא אָמְרַתְּ), give for each of those words "part": the exact words of that bold piece that translate it ({"w": 0, "r": [7], "part": "But didn't"}, {"w": 1, "r": [7], "part": "you say"}). The translation of one word may be split into several bold pieces with explanation between them (מַאי בֵּינַיְיְהוּ: "⟨4⟩What is⟨/4⟩ the practical ⟨5⟩difference between⟨/5⟩"): list them all.
- "english": the EXACT words of the English that translate the marked expression and nothing else: no proper name, no neighbouring word, no added subject (for אמר in אמר רב נחמן answer "said", not "Rav Naḥman said"). Translate the WHOLE expression: if its bold translation is interrupted by explanation, give the continuous passage from its first to its last word ("What is the practical difference between", not "What is").
- "english_phrase": the EXACT continuous passage of the English that translates the whole short Aramaic phrase (bold and any explanation in the middle). It must contain "english".
- "english_before": the EXACT words of the English that translate the Aramaic word just BEFORE the expression in the phrase (null if none or if not translated); "english_after": the same for the word just AFTER it. They must not be part of "english".
Copy character for character, without the ⟨n⟩ markers or any tags, without rewording. If you cannot find it, use null.
Reply only with a JSON array: [{"i": 0, "align": [...], "english": "...", "english_phrase": "...", "english_before": "...", "english_after": "..."}]

English sections:
${JSON.stringify(segs)}

Items:
${JSON.stringify(data, null, 1)}`;
}

/** Un sens trop long pour l'expression n'est pas une traduction de l'expression seule. */
export function plausibleLength(aramaic: string, english: string): boolean {
  const ar = normWord(aramaic).split(' ').filter(Boolean).length || 1;
  const en = english.replace(/…/g, ' ').split(/\s+/).filter(Boolean).length;
  return en <= Math.max(4, 3 * ar + 1);
}

export type Align = { w: number; r: number[]; part?: string };
export type MeaningResult = { meaning: string | null; phrase: string | null; align?: Align[]; before?: string; after?: string };

/** Réponses validées : mot pour mot dans l'anglais de Sefaria, longueurs plausibles, sens contenu dans la phrase. */
export function readMeanings(items: MeaningItem[], raw: string): MeaningResult[] {
  const out: MeaningResult[] = items.map(() => ({ meaning: null, phrase: null }));
  type Raw = { i: number; english: string | null; english_phrase?: string | null; align?: unknown; english_before?: string | null; english_after?: string | null };
  for (const p of parseJSONArray<Raw>(raw)) {
    const r = items[p.i];
    if (!r) continue;
    if (Array.isArray(p.align)) {
      out[p.i].align = (p.align as Align[])
        .filter((a) => a && typeof a.w === 'number' && Array.isArray(a.r))
        .map((a) => ({ w: a.w, r: a.r.filter((n) => typeof n === 'number'), part: typeof a.part === 'string' ? a.part : undefined }));
    }
    for (const k of ['before', 'after'] as const) {
      const t = p[`english_${k}`];
      const v = typeof t === 'string' ? verbatimIn(r.segment.en, t) : null;
      if (v) out[p.i][k] = v;
    }
    if (typeof p.english === 'string') {
      const v = verbatimIn(r.segment.en, p.english);
      if (v && plausibleLength(r.segment.he.slice(r.start, r.end), v)) out[p.i].meaning = v;
    }
    if (typeof p.english_phrase === 'string') {
      const ph = verbatimIn(r.segment.en, p.english_phrase);
      const sp = shortPhrase(r.segment.he, r.start, r.end);
      const arWords = normWord(r.segment.he.slice(sp.start, sp.end)).split(' ').length;
      if (ph && ph.split(' ').length <= 5 * arWords + 12 && (!out[p.i].meaning || ph.includes(out[p.i].meaning!))) out[p.i].phrase = ph;
    }
  }
  return out;
}

export type Piece = { start: number; end: number };
const EDGE = /[\s,.;:?!"“”]/;
function trimPiece(chars: RichChar[], p: Piece): Piece {
  let { start, end } = p;
  while (start < end && EDGE.test(chars[start].c)) start++;
  while (end > start && EDGE.test(chars[end - 1].c)) end--;
  return { start, end };
}
export const piecesText = (chars: RichChar[], pieces: Piece[]) =>
  pieces.map((p) => chars.slice(p.start, p.end).map((c) => c.c).join('')).join(' … ');

/**
 * The bold pieces that translate the expression, found step by step from the first one: forward and
 * backward, a bold piece is taken when it translates a word of the expression; after an unrelated piece the
 * next one is still checked, and the search stops at two unrelated pieces in a row or at the end of the
 * sentence. Unrelated pieces in between are left out (the meaning then has a gap: "B … A"). A bold piece that
 * also translates a neighbouring word is cut to the words of the expression.
 */
export function alignPieces(chars: RichChar[], align: Align[], target: number[]): { pieces: Piece[]; warn: Warn[] } | null {
  const runs = boldRuns(chars);
  const byN = new Map(runs.map((r) => [r.n, r]));
  const words = new Map<number, Set<number>>();
  const parts = new Map<number, Map<number, string>>();
  for (const a of align) {
    for (const n of a.r) {
      if (!byN.has(n)) continue;
      if (!words.has(n)) words.set(n, new Set());
      words.get(n)!.add(a.w);
      if (a.part) {
        if (!parts.has(n)) parts.set(n, new Map());
        parts.get(n)!.set(a.w, a.part);
      }
    }
  }
  const T = new Set(target);
  const related = (n: number) => [...(words.get(n) ?? [])].some((w) => T.has(w));
  const seeds = runs.filter((r) => related(r.n));
  if (!seeds.length) return null;
  const text = (a: number, z: number) => chars.slice(a, z).map((c) => c.c).join('');
  const included = new Set<number>([seeds[0].n]);
  const idx = runs.findIndex((r) => r.n === seeds[0].n);
  for (const dir of [1, -1]) {
    let miss = 0;
    let prev = runs[idx];
    for (let k = idx + dir; k >= 0 && k < runs.length; k += dir) {
      const r = runs[k];
      const between = dir > 0 ? text(prev.end, r.start) : text(r.end, prev.start);
      const end = dir > 0 ? /[.?!]/.test(between) || /[.?!]$/.test(text(prev.start, prev.end)) : /[.?!]/.test(between) || /[.?!]$/.test(text(r.start, r.end));
      if (end) break;
      if (related(r.n)) {
        included.add(r.n);
        miss = 0;
      } else if (++miss >= 2) break;
      prev = r;
    }
  }
  const warn: Warn[] = [];
  // a word of the expression whose bold piece is out of reach
  for (const w of target) {
    const rs = align.find((a) => a.w === w)?.r.filter((n) => byN.has(n)) ?? [];
    if (rs.length && !rs.some((n) => included.has(n))) warn.push('partial');
  }
  const spanOf = (r: Run): Piece => {
    const ws = [...(words.get(r.n) ?? [])];
    if (ws.every((w) => T.has(w))) return { start: r.start, end: r.end };
    // mixed piece: keep only the words of the expression
    const t = text(r.start, r.end);
    let a = Infinity;
    let z = -1;
    for (const w of ws.filter((x) => T.has(x))) {
      const part = parts.get(r.n)?.get(w);
      const at = part ? t.indexOf(part.trim()) : -1;
      if (at < 0) return (warn.push('wide'), { start: r.start, end: r.end });
      a = Math.min(a, at);
      z = Math.max(z, at + part!.trim().length);
    }
    return { start: r.start + a, end: r.start + z };
  };
  const order = runs.filter((r) => included.has(r.n));
  const pieces: Piece[] = [];
  let cur: Piece | null = null;
  let last = -1;
  for (const r of order) {
    const k = runs.findIndex((x) => x.n === r.n);
    const sp = spanOf(r);
    if (cur && k === last + 1) cur.end = sp.end;
    else {
      if (cur) pieces.push(cur);
      cur = { ...sp };
    }
    last = k;
  }
  if (cur) pieces.push(cur);
  const out = pieces.map((p) => trimPiece(chars, p)).filter((p) => p.end > p.start);
  return out.length ? { pieces: out, warn: [...new Set(warn)] } : null;
}

// ---------- fiche complète (commune à l'app et au script) ----------
export type Warn = 'ctx' | 'literal' | 'lexicon' | 'phrase' | 'partial' | 'wide' | 'two';
export type Item = {
  id: string;
  kind: 'master' | 'page';
  seg: Seg;
  match: Match;
  source: Source;
  hint: string[]; // sens de secours (vérifiés mot pour mot dans Sefaria)
  hintIsLexicon: boolean; // le secours vient de gemara-mots.json
  acceptedFr: string[];
  acceptedEn: string[];
};
/** A meaning found in the sentence, before the cards are written. */
export type Resolved = {
  meaning: string;
  pieces: Piece[] | null;
  phrase: string | null;
  warn: Warn[];
  cand?: { meaning: string; pieces: Piece[]; warn: Warn[] }; // the word-by-word answer, when it differs from the direct one
  suspect?: string[]; // reasons to have the meaning reviewed (it touches a neighbouring word, contains a name)
};
/** Result of the check against other places in the Talmud and Jastrow's dictionary (prepare script only). */
export type Review = {
  meaning?: string; // corrected meaning: exact words of this section
  alsoEn?: string; // the usual meaning elsewhere, when it differs from the meaning here
  alsoN?: [number, number]; // how many of the places checked use it
  altEn?: string; // second possible meaning here (with warn 'two')
  jastrow?: boolean; // the meaning here is confirmed by Jastrow's dictionary
  warn?: Warn[];
  clear?: Warn[]; // doubts settled by the check
  useCand?: boolean; // keep the word-by-word answer
};
export type Deps = {
  ask: (prompt: string, maxTokens: number) => Promise<string>;
  tr: (texts: string[]) => Promise<string[]>; // traduction de textes
  trHtml: (htmls: string[]) => Promise<string[]>; // traduction en gardant <b> et <mark>
  log?: (m: string) => void;
  review?: (items: Item[], found: (Resolved | null)[]) => Promise<(Review | null)[]>;
  keepAll?: boolean; // method v4: keep a chosen term even when no meaning was found (the next step supplies it)
};

/** Place le sens dans le texte de Sefaria : de préférence une occurrence en gras, dans la phrase si possible. */
function locate(chars: RichChar[], plain: string, needle: string, from = 0, to = plain.length): number {
  let best = -1;
  for (let i = plain.indexOf(needle, from); i >= 0 && i + needle.length <= to; i = plain.indexOf(needle, i + 1)) {
    if (best < 0) best = i;
    if (chars.slice(i, i + needle.length).every((c) => c.b)) return i;
  }
  return best;
}

/** Asks Claude for the meanings of many occurrences, in batches (a failed batch is split and retried). */
export async function askMeanings(mi: MeaningItem[], deps: Pick<Deps, 'ask' | 'log'>, size = 15): Promise<MeaningResult[]> {
  const res: MeaningResult[] = mi.map(() => ({ meaning: null, phrase: null }));
  const solve = async (from: number, to: number): Promise<void> => {
    try {
      const part = readMeanings(mi.slice(from, to), await deps.ask(meaningPrompt(mi.slice(from, to)), 12000));
      part.forEach((r, k) => (res[from + k] = r));
    } catch (e) {
      deps.log?.(`meanings not found for items ${from}–${to - 1}: ${(e as Error).message}`);
      if (to - from <= 1) return;
      const mid = Math.floor((from + to) / 2);
      await Promise.all([solve(from, mid), solve(mid, to)]);
    }
  };
  const jobs: Promise<void>[] = [];
  for (let i = 0; i < mi.length; i += size) jobs.push(solve(i, Math.min(i + size, mi.length)));
  await Promise.all(jobs);
  return res;
}

/** A meaning never ends on a dangling ", and" / ", but" (the start of the next clause). */
const TAIL = /[\s,;:–—-]+(and|but|or|nor|that|which)$/i;
export function trimTail(m: string): string {
  let t = m.trim();
  for (let k = 0; k < 3 && TAIL.test(t); k++) t = t.replace(TAIL, '').replace(/[\s,;:]+$/, '');
  return t;
}
const sameMeaning = (a: string, b: string) => a.toLowerCase().replace(/[^a-z…]+/g, ' ').trim() === b.toLowerCase().replace(/[^a-z…]+/g, ' ').trim();

/**
 * The meaning of one occurrence. Two answers: the direct one (Claude copies the exact words that translate the
 * expression) is the meaning; the word-by-word one (bold pieces matched to each Aramaic word) is a check. When
 * they differ, the word-by-word answer is kept as a candidate and the review decides. Without a direct answer,
 * the word-by-word one, else the word list.
 */
function resolveRaw(x: Item, r: MeaningResult): Resolved | null {
  const warn: Warn[] = [];
  const ar = x.seg.he.slice(x.match.start, x.match.end);
  const chars = richText(x.seg.enHtml);
  const plain = chars.map((c) => c.c).join('');
  const sameText = plain === x.seg.en.replace(/\s+/g, ' ').trim();
  // word by word
  let cand: Resolved['cand'];
  if (sameText && r.align?.length) {
    const pw = phraseWords(x.seg.he, x.match.start, x.match.end);
    const a = alignPieces(chars, r.align, pw.target);
    if (a) {
      const full = piecesText(chars, a.pieces);
      const cut = trimTail(full);
      const pieces = a.pieces.map((p) => ({ ...p }));
      pieces[pieces.length - 1].end -= full.length - cut.length;
      if (plausibleLength(ar, cut) && pieces[pieces.length - 1].end > pieces[pieces.length - 1].start) cand = { meaning: cut, pieces, warn: a.warn };
    }
  }
  // direct
  let meaning = r.meaning ? trimTail(r.meaning) : null;
  let ph = r.phrase;
  if (meaning && x.hintIsLexicon && normWord(ar).split(' ').length >= 2) {
    // an expression of several words translated by only its first words: the word list's longer meaning
    const m0 = meaning;
    const ext = x.hint
      .map((h) => verbatimIn(x.seg.en, h, true))
      .find((v) => v && v.length > m0.length && v.toLowerCase().startsWith(m0.toLowerCase()) && plausibleLength(ar, v));
    if (ext && !(cand && sameMeaning(cand.meaning, m0))) {
      meaning = ext;
      if (ph && !ph.includes(ext)) ph = ext.includes(ph) ? ext : null;
    }
  }
  if (meaning) {
    if (cand && sameMeaning(cand.meaning, meaning)) return { meaning: cand.meaning, pieces: cand.pieces, phrase: ph, warn: cand.warn };
    return { meaning, pieces: null, phrase: ph, warn, cand };
  }
  if (cand) return { meaning: cand.meaning, pieces: cand.pieces, phrase: ph, warn: cand.warn };
  meaning = x.hint.map((h) => verbatimIn(x.seg.en, h, true)).find((v) => v && plausibleLength(ar, v)) ?? null;
  if (!meaning) return null;
  if (x.hintIsLexicon) warn.push('lexicon');
  return { meaning, pieces: null, phrase: ph, warn };
}

/** Capitalized words (other than the first) are usually names or neighbouring words: "Rabbi Yehuda", "Moses". */
const NAME_OK = new Set(['I', 'God', 'Torah', 'Shabbat', 'Festival', 'Festivals', 'Temple', 'Sages', 'Master', 'Merciful', 'Holy', 'Blessed', 'One', 'Name', 'Heaven', 'Israel', 'Jew', 'Jews', 'Mishna', 'Gemara', 'Tanna', 'Amora']);
function hasName(meaning: string, aramaic: string, hint: string[]): boolean {
  const words = meaning.replace(/[“”"’']/g, ' ').split(/[\s…]+/).filter(Boolean);
  const inHint = (w: string) => hint.some((h) => h.includes(w));
  return words.slice(1).some((w) => /^[A-Z]/.test(w) && !NAME_OK.has(w.replace(/[^A-Za-z]/g, '')) && !inHint(w)) && !/[A-Z]/.test(aramaic);
}

/**
 * The meaning, then two boundary checks: it must not contain the translation of the word before or after the
 * expression (A and C in "A B C": from Claude's separate answers and from the bold pieces matched to those
 * words), and a name inside it is suspicious. Either one sends the card to the review.
 */
export function resolveMeaning(x: Item, r: MeaningResult): Resolved | null {
  const f = resolveRaw(x, r);
  if (!f) return null;
  const suspect: string[] = [];
  const m = f.meaning.toLowerCase();
  for (const k of ['before', 'after'] as const) {
    const n = r[k]?.toLowerCase();
    if (n && n.length >= 4 && n !== m && (new RegExp(`(^|\\W)${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|\\W)`).test(m) || overlapWords(m, n))) suspect.push(`contains the translation of the word ${k} it`);
  }
  if (r.align?.length) {
    const chars = richText(x.seg.enHtml);
    const plain = chars.map((c) => c.c).join('');
    const pw = phraseWords(x.seg.he, x.match.start, x.match.end);
    const T = new Set(pw.target);
    const at = f.pieces?.length ? f.pieces : (() => {
      const i = plain.indexOf(f.meaning);
      return i >= 0 ? [{ start: i, end: i + f.meaning.length }] : [];
    })();
    const runs = boldRuns(chars);
    for (const a of r.align) {
      if (T.has(a.w)) continue;
      for (const n of a.r) {
        const run = runs.find((q) => q.n === n);
        if (!run || r.align.some((b) => T.has(b.w) && b.r.includes(n))) continue; // a piece shared with the expression is cut elsewhere
        if (at.some((p) => p.start < run.end && run.start < p.end)) suspect.push(`contains the bold piece of a neighbouring word ("${plain.slice(run.start, run.end)}")`);
      }
    }
  }
  if (hasName(f.meaning, x.seg.he.slice(x.match.start, x.match.end), x.hint)) suspect.push('contains a name');
  return suspect.length ? { ...f, suspect: [...new Set(suspect)] } : f;
}
/** The last word of one and the first word of the other overlap ("… said to Moses" / "Moses as follows"). */
function overlapWords(a: string, b: string): boolean {
  const wa = a.split(/\s+/);
  const wb = b.split(/\s+/);
  return wb.length > 1 && wa.length > 1 && (a.endsWith(wb.slice(0, 2).join(' ')) || a.startsWith(wb.slice(-2).join(' ')));
}

/**
 * Construit les fiches : sens exact de l'occurrence, phrase courte (araméen, anglais de Sefaria avec gras,
 * français avec gras), sens français tiré de la phrase française, avertissements en cas de doute.
 */
export async function buildEntries(items: Item[], deps: Deps): Promise<WordEntry[]> {
  if (!items.length) return [];
  const mi: MeaningItem[] = items.map((x) => ({ word: x.seg.he.slice(x.match.start, x.match.end), segment: x.seg, start: x.match.start, end: x.match.end }));
  const res = await askMeanings(mi, deps);
  // second chance for the items still without a verified short sentence, in fresh small batches
  const again = res.map((r, i) => (r.phrase && r.align ? -1 : i)).filter((i) => i >= 0);
  for (let k = 0; k < again.length; k += 8) {
    const idx = again.slice(k, k + 8);
    try {
      const part = readMeanings(idx.map((i) => mi[i]), await deps.ask(meaningPrompt(idx.map((i) => mi[i])), 8000));
      part.forEach((r, j) => {
        const cur = res[idx[j]];
        if ((r.phrase && r.align) || (r.meaning && !cur.meaning) || (r.align && !cur.align)) res[idx[j]] = r;
      });
    } catch (e) {
      deps.log?.(`second pass failed: ${(e as Error).message}`);
    }
  }
  const found = items.map((x, i) => resolveMeaning(x, res[i]));
  const reviews = deps.review ? await deps.review(items, found).catch((e) => (deps.log?.(`check skipped: ${(e as Error).message}`), items.map(() => null))) : items.map(() => null);

  type Built = { x: Item; warn: Warn[]; meaning: string; p: { start: number; end: number }; markHtml?: string; pieces: number; rv: Review | null };
  const built: Built[] = [];
  items.forEach((x, i) => {
    const f = found[i];
    if (!f) {
      if (deps.keepAll) built.push({ x, warn: ['phrase'], meaning: '', p: shortPhrase(x.seg.he, x.match.start, x.match.end), pieces: 1, rv: null });
      return;
    }
    const rv = reviews[i];
    let { meaning, pieces } = f;
    const chars = richText(x.seg.enHtml);
    const plain = chars.map((c) => c.c).join('');
    const sameText = plain === x.seg.en.replace(/\s+/g, ' ').trim();
    let fw = f.warn;
    if (rv?.useCand && f.cand) {
      meaning = f.cand.meaning;
      pieces = f.cand.pieces;
      fw = f.cand.warn;
    }
    const warn: Warn[] = [...fw];
    if (!(rv?.useCand && f.cand) && rv?.meaning && rv.meaning !== meaning) {
      const ms = sameText ? locate(chars, plain, rv.meaning) : -1;
      meaning = rv.meaning;
      pieces = ms >= 0 ? [{ start: ms, end: ms + rv.meaning.length }] : null;
      for (const k of ['partial', 'wide', 'literal', 'lexicon'] as Warn[]) if (warn.includes(k)) warn.splice(warn.indexOf(k), 1);
    }
    for (const k of rv?.clear ?? []) if (warn.includes(k)) warn.splice(warn.indexOf(k), 1);
    for (const k of rv?.warn ?? []) warn.push(k);
    const p = shortPhrase(x.seg.he, x.match.start, x.match.end);
    const b: Built = { x, warn, meaning, p, pieces: 1, rv };
    const ph = f.phrase;
    if (ph && sameText) {
      const ps = plain.indexOf(ph);
      if (ps >= 0) {
        if (!pieces) {
          const ms = locate(chars, plain, meaning, ps, ps + ph.length);
          if (ms >= 0) pieces = [{ start: ms, end: ms + meaning.length }];
        }
        if (pieces) {
          const a = Math.min(ps, pieces[0].start);
          const z = Math.max(ps + ph.length, pieces[pieces.length - 1].end);
          const arWords = normWord(x.seg.he.slice(p.start, p.end)).split(' ').length;
          if (text(chars, a, z).split(' ').length <= 5 * arWords + 12) {
            b.markHtml = renderRich(chars, a, z, pieces);
            b.pieces = pieces.length;
            // literal: each piece starts and ends on Sefaria's bold (explanation inside a piece is fine)
            if (pieces.some((q) => !chars[q.start]?.b || !chars[q.end - 1]?.b)) warn.push('literal');
          }
        }
      }
    }
    if (!b.markHtml) {
      warn.push('phrase');
      if (sameText) {
        const ms = locate(chars, plain, meaning);
        if (ms >= 0 && !chars.slice(ms, ms + meaning.length).every((c) => c.b)) warn.push('literal');
      }
    }
    built.push(b);
  });

  // traductions : phrases marquées (gras + <mark>), sections avec gras, sens seuls en secours
  const withPhrase = built.filter((b) => b.markHtml);
  const phraseFr = withPhrase.length ? await deps.trHtml(withPhrase.map((b) => b.markHtml!)) : [];
  const sections = [...new Set(built.map((b) => b.x.seg.enHtml))];
  const sectionFr = sections.length ? await deps.trHtml(sections.map(boldOnlyHtml)) : [];
  const frOf = new Map<Built, { phraseFrHtml: string; meaningFr: string | null }>();
  withPhrase.forEach((b, k) => {
    const out = phraseFr[k] ?? '';
    const marks = [...out.matchAll(/<mark>([\s\S]*?)<\/mark>/g)].map((m) => htmlText(m[1]).replace(/^[\s,.;:!?]+|[\s,.;:!?]+$/g, ''));
    const word = marks.length === b.pieces && marks.every(Boolean) ? marks.join(' … ') : '';
    frOf.set(b, { phraseFrHtml: out, meaningFr: word || null });
  });
  const alone = built.filter((b) => !frOf.get(b)?.meaningFr);
  const extra = built.flatMap((b) => [b.rv?.alsoEn, b.rv?.altEn].filter((t): t is string => !!t));
  const aloneFr = alone.length || extra.length ? await deps.tr([...alone.map((b) => b.meaning), ...extra]) : [];
  const extraFr = new Map(extra.map((t, k) => [t, aloneFr[alone.length + k]]));
  alone.forEach((b, k) => {
    b.warn.push('ctx');
    const f = frOf.get(b);
    frOf.set(b, { phraseFrHtml: f?.phraseFrHtml ?? '', meaningFr: aloneFr[k] });
  });
  const plainSectionFr = await deps.tr(sectionFr.map(htmlText));

  return built.map((b) => {
    const f = frOf.get(b)!;
    const si = sections.indexOf(b.x.seg.enHtml);
    const rv = b.rv;
    return {
      id: b.x.id,
      kind: b.x.kind,
      he: b.x.seg.he.slice(b.x.match.start, b.x.match.end),
      ref: b.x.seg.ref,
      sentenceHe: b.x.seg.he,
      hlStart: b.x.match.start,
      hlEnd: b.x.match.end,
      sentenceEnHtml: b.x.seg.enHtml,
      sentenceEn: b.x.seg.en,
      meaningEn: b.meaning,
      meaningFr: f.meaningFr ?? '',
      sentenceFr: plainSectionFr[si] ?? '',
      sentenceFrHtml: sectionFr[si],
      acceptedFr: b.x.acceptedFr,
      acceptedEn: rv?.altEn ? [...b.x.acceptedEn, rv.altEn] : b.x.acceptedEn,
      source: b.x.source,
      v: 4,
      phraseStart: b.p.start,
      phraseEnd: b.p.end,
      phraseEnHtml: b.markHtml,
      phraseFrHtml: f.phraseFrHtml || undefined,
      warn: b.warn.length ? [...new Set(b.warn)] : undefined,
      alsoEn: rv?.alsoEn,
      alsoFr: rv?.alsoEn ? extraFr.get(rv.alsoEn) : undefined,
      alsoN: rv?.alsoN,
      altEn: rv?.altEn,
      altFr: rv?.altEn ? extraFr.get(rv.altEn) : undefined,
      jastrow: rv?.jastrow || undefined,
    } as WordEntry;
  });
}

const text = (chars: RichChar[], a: number, z: number) => chars.slice(a, z).map((c) => c.c).join('');

/**
 * Key terms of a daf, chosen by the subjects discussed (sugya by sugya), as in a study summary:
 * the action in dispute, the objects discussed, the phrases that separate one case from another,
 * the concept behind a ruling. Each term gets an importance level (1 = essential … 3 = secondary).
 */
export function pageWordsPrompt(pageRef: string, segments: Seg[], masterWords: string[]): string {
  const segs = segments.map((s, i) => ({ i, aramaic: s.he, english_html: boldOnlyHtml(s.enHtml) }));
  return `You are preparing a study list of key terms for one daf of the Talmud Bavli (${pageRef}, Sefaria text with the William Davidson / Steinsaltz English, where the literal translation is in <b>bold</b>).

Step 1. Split the daf into its sugyot (the Mishna counts as its own sugya), in order, and name each one's topic in a few English words.

Step 2. For each sugya, choose the terms a student must know to follow THAT discussion, most important first. Pick what a good study summary would put in its "key terms" table:
- the action or ruling the dispute is about (e.g. מוֹלְלִין מְלִילוֹת, מְפָרְכִין);
- the objects being discussed (e.g. אֲסוּרְיָיתָא דְּחַרְדְּלָא);
- the phrases that distinguish one case from another (e.g. מִיָּד לְיָד vs עַל יָד עַל יָד, שֶׁהוּרְמוּ מֵאֶמֶשׁ vs מֵהַיּוֹם);
- the concept behind a ruling (e.g. כֵּיוָן דִּמְשַׁנֵּי, עוֹבְדָא דְּחוֹל).
Keep terms as whole expressions (1 to 5 words). There is no fixed number: usually 2 to 6 per sugya.

Give each term a level:
- 1 = essential: you cannot follow the sugya without it;
- 2 = important: it helps you follow the argument;
- 3 = useful but secondary. General Gemara phrasing that appears on the daf (e.g. קָא סָלְקָא דַּעְתָּךְ, מַאן דְּשָׁרֵי, דִּסְתַם לַן תַּנָּא) is always level 3.

Rules:
- No proper names (Sages, places).
- Do not list these words on their own; they are studied separately: ${masterWords.join(', ')}. (A longer expression that contains one of them is fine.)
- "aramaic": an exact copy of a passage of that segment's "aramaic" field (vowels may be left out).
- "english": an exact copy, character for character and without tags, of the words in that segment's English that translate this passage, preferably the bold. It must be the COMPLETE meaning of the passage: never stop in the middle of a phrase (not "we have nothing other" for "we have nothing other than"), never add a name or a neighbouring word. At most 8 words.
- "i": the segment number.
- "lang": the language of the term itself: "aramaic", "hebrew" (e.g. Mishna, baraita or verse language), or "both" if the same word is used in both.

Reply only with a JSON array, in sugya order and, within a sugya, most important first:
[{"sugya": 1, "topic": "...", "i": 0, "aramaic": "...", "english": "...", "level": 1, "role": "action|object|distinction|concept|phrasing", "lang": "aramaic|hebrew|both"}]

${JSON.stringify(segs)}`;
}

export type PageWord = {
  aramaic: string;
  english: string;
  segIndex: number;
  level?: 1 | 2 | 3;
  sugya?: number;
  topic?: string;
  role?: string;
  lang?: 'ar' | 'he' | 'both';
};

/** An English meaning that ends on a dangling word was cut in the middle of a phrase. */
const DANGLING = /\b(a|an|the|of|to|than|with|and|or|that|which|for|from|by|in|on|at|as|is|are|be|not|no|other)$/i;

/** Keeps only terms checked word for word in Sefaria, with a complete meaning, not in the core list, without repeats. */
export function readPageWords(segments: Seg[], masterWords: string[], raw: string, why?: Record<string, number>): PageWord[] {
  const no = (k: string) => why && (why[k] = (why[k] ?? 0) + 1);
  const masterNorm = masterWords.map(normWord);
  const out: PageWord[] = [];
  const seen = new Set<string>();
  type Raw = { i: number; aramaic: string; english: string; level?: number; sugya?: number; topic?: string; role?: string; lang?: string };
  const all = parseJSONArray<Raw>(raw);
  if (why) why.proposed = all.length;
  for (const p of all) {
    if (typeof p.aramaic !== 'string' || typeof p.english !== 'string') { no('bad item'); continue; }
    // the segment Claude gave, else another segment of the page where both the Aramaic and the English are found
    let i = p.i;
    if (!segments[i] || !containsExact(segments[i].he, p.aramaic)) {
      const j = segments.findIndex((sg) => containsExact(sg.he, p.aramaic) && verbatimIn(sg.en, p.english));
      if (j >= 0) i = j;
    }
    const seg = segments[i];
    if (!seg) { no('bad item'); continue; }
    const m = containsExact(seg.he, p.aramaic) ?? findWord(seg.he, p.aramaic, true);
    const en = verbatimIn(seg.en, p.english);
    if (!m) { no('Aramaic not in the segment'); continue; }
    if (!en) { no('English not in the segment'); continue; }
    if (DANGLING.test(en.replace(/[\s,.;:!?]+$/, ''))) { no('English cut mid-phrase'); continue; }
    if (!plausibleLength(seg.he.slice(m.start, m.end), en)) { no('English too long'); continue; }
    const n = normWord(p.aramaic);
    if (seen.has(n)) { no('repeated'); continue; }
    const bare = n.replace(/^[וד]{1,2}/, '');
    if (masterNorm.some((w) => w === n || w === bare)) { no('core word'); continue; }
    seen.add(n);
    const level = p.level === 1 || p.level === 2 || p.level === 3 ? p.level : 3;
    out.push({
      aramaic: seg.he.slice(m.start, m.end),
      english: en,
      segIndex: i,
      level,
      sugya: typeof p.sugya === 'number' ? p.sugya : undefined,
      topic: typeof p.topic === 'string' ? p.topic : undefined,
      role: typeof p.role === 'string' ? p.role : undefined,
      lang: p.lang === 'aramaic' ? 'ar' : p.lang === 'hebrew' ? 'he' : p.lang === 'both' ? 'both' : undefined,
    });
  }
  return out;
}

/** The same term on different pages (prefix ו/ד ignored): used to avoid teaching it twice. */
export const termKey = (aramaic: string) => normWord(aramaic).replace(/^[וד]{1,2}(?=[^ ]{2})/, '');

/** « Il demande / veut » → [« Il demande », « veut »] ; retire « ? », « … ». */
export function variants(s: string): string[] {
  return s
    .split('/')
    .map((x) => x.replace(/[?…]|\.\.\./g, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

export const pageWordId = (pageRef: string, aramaic: string) => `p:${pageRef}:${normWord(aramaic)}`;
export const masterId = (n: number) => `m:${n}`;

/** Adresse publique des pages préparées à l'avance (servies par GitHub Pages). */
export const PREPARED_BASE = process.env.EXPO_PUBLIC_PREVIEW === '1' ? 'data' : 'https://abouhadana.github.io/Guemara-words/data'; // the owner's test copy has its data beside the page
export const preparedPath = (tractate: string, daf: string) => `${tractate.replace(/ /g, '_')}/${daf}.json`;
