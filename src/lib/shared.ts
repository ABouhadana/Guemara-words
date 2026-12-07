// Logique commune à l'app et au script de préparation (aucune dépendance React Native).
import { containsExact, decodeEntities, Match, normWord } from './hebrew';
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
export function renderRich(chars: RichChar[], start: number, end: number, mark?: { start: number; end: number }): string {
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
  return runs(start, mark.start) + '<mark>' + runs(mark.start, mark.end) + '</mark>' + runs(mark.end, end);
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

export function meaningPrompt(items: MeaningItem[]): string {
  const refs: string[] = [];
  const segs: { s: number; english_html: string }[] = [];
  const data = items.map((r, i) => {
    let k = refs.indexOf(r.segment.ref);
    if (k < 0) {
      refs.push(r.segment.ref);
      k = refs.length - 1;
      segs.push({ s: k, english_html: boldOnlyHtml(r.segment.enHtml) });
    }
    const p = shortPhrase(r.segment.he, r.start, r.end);
    return {
      i,
      s: k,
      aramaic_expression: r.segment.he.slice(r.start, r.end),
      aramaic_phrase: markOccurrence(r.segment.he.slice(p.start, p.end), r.start - p.start, r.end - p.start),
    };
  });
  return `Tu aides un étudiant à apprendre le vocabulaire araméen de la Guémara.
Pour chaque élément, "aramaic_phrase" est une courte phrase araméenne (Talmud Bavli, Sefaria) où une expression est entourée de ⟦ ⟧. "s" renvoie à la traduction anglaise de Sefaria (William Davidson / Steinsaltz) de toute la section, où la traduction littérale est en <b>gras</b> et les explications ajoutées en texte normal.
Pour chaque élément, donne :
- "english" : les mots EXACTS de l'anglais qui traduisent CETTE occurrence entourée de ⟦ ⟧, et rien d'autre : pas de nom propre, pas de mot voisin, pas de sujet ajouté (pour « אמר » dans « אמר רב נחמן », réponds « said », pas « Rav Naḥman said »). Prends-les de préférence dans le gras. Traduis TOUTE l'expression : si sa traduction en gras est coupée par des mots d'explication, donne le passage continu du premier au dernier mot qui la traduit, explication du milieu comprise (pour « מאי בינייהו », réponds « What is the practical difference between », pas « What is » ; pour « תא שמע », « Come and hear », pas « Come ») ;
- "english_phrase" : le passage EXACT et continu de l'anglais qui traduit toute la courte phrase araméenne (gras et éventuels mots d'explication au milieu compris). Il doit contenir "english".
Copie caractère pour caractère, sans balises HTML, sans reformuler ni corriger. Si tu ne trouves pas, mets null.
Réponds uniquement par un tableau JSON : [{"i": 0, "english": "...", "english_phrase": "..."}]

Traductions anglaises :
${JSON.stringify(segs)}

Éléments :
${JSON.stringify(data, null, 1)}`;
}

/** Un sens trop long pour l'expression n'est pas une traduction de l'expression seule. */
export function plausibleLength(aramaic: string, english: string): boolean {
  const ar = normWord(aramaic).split(' ').filter(Boolean).length || 1;
  const en = english.split(/\s+/).filter(Boolean).length;
  return en <= Math.max(4, 3 * ar + 1);
}

export type MeaningResult = { meaning: string | null; phrase: string | null };

/** Réponses validées : mot pour mot dans l'anglais de Sefaria, longueurs plausibles, sens contenu dans la phrase. */
export function readMeanings(items: MeaningItem[], raw: string): MeaningResult[] {
  const out: MeaningResult[] = items.map(() => ({ meaning: null, phrase: null }));
  for (const p of parseJSONArray<{ i: number; english: string | null; english_phrase?: string | null }>(raw)) {
    const r = items[p.i];
    if (!r) continue;
    if (typeof p.english === 'string') {
      const v = verbatimIn(r.segment.en, p.english);
      if (v && plausibleLength(r.segment.he.slice(r.start, r.end), v)) out[p.i].meaning = v;
    }
    if (typeof p.english_phrase === 'string' && out[p.i].meaning) {
      const ph = verbatimIn(r.segment.en, p.english_phrase);
      const sp = shortPhrase(r.segment.he, r.start, r.end);
      const arWords = normWord(r.segment.he.slice(sp.start, sp.end)).split(' ').length;
      if (ph && ph.includes(out[p.i].meaning!) && ph.split(' ').length <= 5 * arWords + 12) out[p.i].phrase = ph;
    }
  }
  return out;
}

// ---------- fiche complète (commune à l'app et au script) ----------
export type Warn = 'ctx' | 'literal' | 'lexicon' | 'phrase';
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
export type Deps = {
  ask: (prompt: string, maxTokens: number) => Promise<string>;
  tr: (texts: string[]) => Promise<string[]>; // traduction de textes
  trHtml: (htmls: string[]) => Promise<string[]>; // traduction en gardant <b> et <mark>
  log?: (m: string) => void;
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

/**
 * Construit les fiches : sens exact de l'occurrence, phrase courte (araméen, anglais de Sefaria avec gras,
 * français avec gras), sens français tiré de la phrase française, avertissements en cas de doute.
 */
export async function buildEntries(items: Item[], deps: Deps): Promise<WordEntry[]> {
  if (!items.length) return [];
  const mi: MeaningItem[] = items.map((x) => ({ word: x.seg.he.slice(x.match.start, x.match.end), segment: x.seg, start: x.match.start, end: x.match.end }));
  const res: MeaningResult[] = items.map(() => ({ meaning: null, phrase: null }));
  // batches of 15; a batch that fails is split in two and retried (down to single items)
  const solve = async (from: number, to: number): Promise<void> => {
    try {
      const part = readMeanings(mi.slice(from, to), await deps.ask(meaningPrompt(mi.slice(from, to)), 8000));
      part.forEach((r, k) => (res[from + k] = r));
    } catch (e) {
      deps.log?.(`meanings not found for items ${from}–${to - 1}: ${(e as Error).message}`);
      if (to - from <= 1) return;
      const mid = Math.floor((from + to) / 2);
      await Promise.all([solve(from, mid), solve(mid, to)]);
    }
  };
  const jobs: Promise<void>[] = [];
  for (let i = 0; i < mi.length; i += 15) jobs.push(solve(i, Math.min(i + 15, mi.length)));
  await Promise.all(jobs);
  // second chance for the items still without a verified short sentence, in fresh small batches
  const again = res.map((r, i) => (r.phrase ? -1 : i)).filter((i) => i >= 0);
  for (let k = 0; k < again.length; k += 8) {
    const idx = again.slice(k, k + 8);
    try {
      const part = readMeanings(idx.map((i) => mi[i]), await deps.ask(meaningPrompt(idx.map((i) => mi[i])), 4000));
      part.forEach((r, j) => {
        const cur = res[idx[j]];
        if (r.phrase || (r.meaning && !cur.meaning)) res[idx[j]] = r;
      });
    } catch (e) {
      deps.log?.(`second pass failed: ${(e as Error).message}`);
    }
  }

  type Built = { x: Item; warn: Warn[]; meaning: string; p: { start: number; end: number }; phraseEnHtml?: string; markHtml?: string };
  const built: Built[] = [];
  items.forEach((x, i) => {
    const warn: Warn[] = [];
    let meaning = res[i].meaning;
    const ar = x.seg.he.slice(x.match.start, x.match.end);
    if (!meaning) {
      meaning = x.hint.map((h) => verbatimIn(x.seg.en, h, true)).find((v) => v && plausibleLength(ar, v)) ?? null;
      if (meaning && x.hintIsLexicon) warn.push('lexicon');
    }
    if (!meaning) return;
    // An expression of several words translated by only its first words ("What is" for מאי בינייהו):
    // take the word list's meaning when it is in this section, starts with those words and is longer.
    let ph0 = res[i].phrase;
    if (x.hintIsLexicon && normWord(ar).split(' ').length >= 2) {
      const m0 = meaning;
      const ext = x.hint
        .map((h) => verbatimIn(x.seg.en, h, true))
        .find((v) => v && v.length > m0.length && v.toLowerCase().startsWith(m0.toLowerCase()) && plausibleLength(ar, v));
      if (ext) {
        meaning = ext;
        if (ph0 && !ph0.includes(ext)) ph0 = ext.includes(ph0) ? ext : null;
      }
    }
    const p = shortPhrase(x.seg.he, x.match.start, x.match.end);
    const chars = richText(x.seg.enHtml);
    const plain = chars.map((c) => c.c).join('');
    const sameText = plain === x.seg.en.replace(/\s+/g, ' ').trim();
    const b: Built = { x, warn, meaning, p };
    const ph = ph0;
    if (ph && sameText) {
      const ps = plain.indexOf(ph);
      const ms = locate(chars, plain, meaning, ps, ps + ph.length);
      if (ps >= 0 && ms >= 0) {
        b.phraseEnHtml = renderRich(chars, ps, ps + ph.length);
        b.markHtml = renderRich(chars, ps, ps + ph.length, { start: ms, end: ms + meaning.length });
        if (!chars.slice(ms, ms + meaning.length).every((c) => c.b)) warn.push('literal');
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
    const marks = [...out.matchAll(/<mark>([\s\S]*?)<\/mark>/g)];
    const word = marks.length === 1 ? htmlText(marks[0][1]).replace(/^[\s,.;:!?]+|[\s,.;:!?]+$/g, '') : '';
    frOf.set(b, { phraseFrHtml: out, meaningFr: word || null });
  });
  const alone = built.filter((b) => !frOf.get(b)?.meaningFr);
  const aloneFr = alone.length ? await deps.tr(alone.map((b) => b.meaning)) : [];
  alone.forEach((b, k) => {
    b.warn.push('ctx');
    const f = frOf.get(b);
    frOf.set(b, { phraseFrHtml: f?.phraseFrHtml ?? '', meaningFr: aloneFr[k] });
  });
  const plainSectionFr = await deps.tr(sectionFr.map(htmlText));

  return built.map((b) => {
    const f = frOf.get(b)!;
    const si = sections.indexOf(b.x.seg.enHtml);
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
      acceptedEn: b.x.acceptedEn,
      source: b.x.source,
      v: 3,
      phraseStart: b.p.start,
      phraseEnd: b.p.end,
      phraseEnHtml: b.markHtml ? b.markHtml.replace(/<\/?mark>/g, (t) => t) : undefined,
      phraseFrHtml: f.phraseFrHtml || undefined,
      warn: b.warn.length ? [...new Set(b.warn)] : undefined,
    } as WordEntry;
  });
}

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
export function readPageWords(segments: Seg[], masterWords: string[], raw: string): PageWord[] {
  const masterNorm = masterWords.map(normWord);
  const out: PageWord[] = [];
  const seen = new Set<string>();
  type Raw = { i: number; aramaic: string; english: string; level?: number; sugya?: number; topic?: string; role?: string; lang?: string };
  for (const p of parseJSONArray<Raw>(raw)) {
    const seg = segments[p.i];
    if (!seg || typeof p.aramaic !== 'string' || typeof p.english !== 'string') continue;
    const m = containsExact(seg.he, p.aramaic);
    const en = verbatimIn(seg.en, p.english);
    if (!m || !en) continue;
    if (DANGLING.test(en.replace(/[\s,.;:!?]+$/, '')) || !plausibleLength(seg.he.slice(m.start, m.end), en)) continue;
    const n = normWord(p.aramaic);
    if (seen.has(n)) continue;
    const bare = n.replace(/^[וד]{1,2}/, '');
    if (masterNorm.some((w) => w === n || w === bare)) continue;
    seen.add(n);
    const level = p.level === 1 || p.level === 2 || p.level === 3 ? p.level : 3;
    out.push({
      aramaic: seg.he.slice(m.start, m.end),
      english: en,
      segIndex: p.i,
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
export const PREPARED_BASE = 'https://abouhadana.github.io/Guemara-words/data';
export const preparedPath = (tractate: string, daf: string) => `${tractate.replace(/ /g, '_')}/${daf}.json`;
