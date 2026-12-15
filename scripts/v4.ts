// Method v4 (test): see claude/translation-method-v4-plan.md in the project.
// Used by prepare.ts when V4=1. Everything here works on the cards built by buildEntries (literal meaning from
// Sefaria) and adds: terms chosen by word positions, core words longest-first without names, a plain meaning
// (blind to ArtScroll) with Steinsaltz's Hebrew and Jastrow, code checks, the ArtScroll check of every card,
// and two blind judges for the hard cases. Results go to the private repo (OUT_DIR); nothing is published.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { normWord, findWord, Match } from '../src/lib/hebrew';
import { boldOnlyHtml, markOccurrence, parseJSONArray, Seg, shortPhrase, PageWord } from '../src/lib/shared';
import type { WordEntry } from '../src/lib/words';

export const V4 = process.env.V4 === '1';
export const PRIVATE = process.env.PRIVATE_DIR || 'private';
const ART_DIR = process.env.ARTSCROLL_DIR || path.join(PRIVATE, 'artscroll');
export const JUDGE1 = process.env.JUDGE1_MODEL || 'claude-opus-5-5';
export const JUDGE2 = process.env.JUDGE2_MODEL || 'claude-sonnet-5-5';

export type Ask = (prompt: string, maxTokens: number, model?: string, step?: string) => Promise<string>;
export type SefariaGet = <T>(url: string) => Promise<T>;

// ---------- caches (saved in the private repo, reused by every later run) ----------
export const hash = (s: string) => crypto.createHash('sha1').update(s).digest('hex');
function cacheFile(kind: string, key: string) {
  const h = hash(key);
  return path.join(PRIVATE, 'cache', kind, h.slice(0, 2), `${h}.json`);
}
export function cacheGet<T>(kind: string, key: string): T | undefined {
  try {
    return JSON.parse(fs.readFileSync(cacheFile(kind, key), 'utf8')) as T;
  } catch {
    return undefined;
  }
}
export function cachePut(kind: string, key: string, value: unknown) {
  const f = cacheFile(kind, key);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(value));
}

/** Tokens and calls per step, and how many answers came from the cache (the run's report). */
export const steps: Record<string, { calls: number; cached: number; input: number; output: number; model: Record<string, number> }> = {};
export function countStep(step: string, model: string, cached: boolean, input = 0, output = 0) {
  const s = (steps[step] ??= { calls: 0, cached: 0, input: 0, output: 0, model: {} });
  if (cached) s.cached++;
  else {
    s.calls++;
    s.input += input;
    s.output += output;
    s.model[model] = (s.model[model] ?? 0) + 1;
  }
}
/** Estimated cost in dollars (prices per million tokens, input/output; adjustable). */
const PRICE: Record<string, [number, number]> = { opus: [15, 75], sonnet: [3, 15], haiku: [1, 5] };
export function stepCost() {
  const out: Record<string, number> = {};
  for (const [k, s] of Object.entries(steps)) {
    let c = 0;
    const calls = Object.values(s.model).reduce((a, b) => a + b, 0) || 1;
    for (const [m, n] of Object.entries(s.model)) {
      const p = PRICE[Object.keys(PRICE).find((x) => m.includes(x)) ?? 'sonnet'];
      c += (n / calls) * (s.input * p[0] + s.output * p[1]) / 1e6;
    }
    out[k] = Math.round(c * 100) / 100;
  }
  return out;
}

// ---------- 2. term selection by word positions ----------
const numbered = (he: string) => he.split(/\s+/).filter(Boolean).map((w, j) => `${j}:${w}`).join(' ');
/** Character positions of words from..to (inclusive) in a segment. */
export function wordSpan(he: string, from: number, to: number): Match | null {
  const re = /\S+/g;
  const pos: [number, number][] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(he))) pos.push([m.index, m.index + m[0].length]);
  if (from < 0 || to < from || to >= pos.length) return null;
  let end = pos[to][1];
  while (end > pos[from][0] && /[,.:;?!׃]/.test(he[end - 1])) end--;
  return { start: pos[from][0], end };
}

export function termsPrompt(pageRef: string, segments: Seg[], masterWords: string[]): string {
  const segs = segments.map((s, i) => ({ i, aramaic_words: numbered(s.he), english_html: boldOnlyHtml(s.enHtml) }));
  return `You are preparing a study list of key terms for one daf of the Talmud Bavli (${pageRef}). Each segment's Aramaic is given word by word, each word with its number ("3:טַעְמָא"); the English is the William Davidson / Steinsaltz translation, literal translation in <b>bold</b>.

Step 1. Split the daf into its sugyot (the Mishna counts as its own sugya), in order, and name each one's topic in a few English words.

Step 2. For each sugya, choose the terms a student must know to follow THAT discussion, most important first: the action or ruling in dispute, the objects discussed, the phrases that distinguish one case from another, the concept behind a ruling. Keep terms as whole expressions (1 to 5 consecutive words), complete (with their negation, e.g. אֵין מוֹצִיאִין, never מוֹצִיאִין alone when the text has אֵין). Usually 2 to 6 per sugya.

Levels: 1 = essential (cannot follow the sugya without it); 2 = important; 3 = useful but secondary. General Gemara phrasing (e.g. קָא סָלְקָא דַּעְתָּךְ, דִּסְתַם לַן תַּנָּא) is always level 3.

Rules:
- No proper names (Sages, places), and no expression that is part of a name (מָר in מָר זוּטְרָא).
- Do not list these words on their own; they are studied separately: ${masterWords.join(', ')}. A longer expression that contains one of them is fine.
- Give the term by POSITION: "i" = segment number, "from" and "to" = numbers of its first and last word in that segment (consecutive words only).
- "english": the words of that segment's English that translate it (for information; it is checked later).
- "lang": "aramaic", "hebrew" (Mishna, baraita, verse language) or "both".

Reply only with a JSON array, in sugya order and, within a sugya, most important first:
[{"sugya": 1, "topic": "...", "i": 0, "from": 3, "to": 4, "english": "...", "level": 1, "role": "action|object|distinction|concept|phrasing", "lang": "aramaic|hebrew|both"}]

${JSON.stringify(segs)}`;
}

/** Terms cut from the page by position: never "not on the page". Drops only repeats, names-only and core words alone. */
export function readTerms(segments: Seg[], masterWords: string[], raw: string, why: Record<string, number>): PageWord[] {
  const no = (k: string) => (why[k] = (why[k] ?? 0) + 1);
  const masterNorm = masterWords.map(normWord);
  type Raw = { i: number; from: number; to: number; english?: string; level?: number; sugya?: number; topic?: string; role?: string; lang?: string };
  const all = parseJSONArray<Raw>(raw);
  why.proposed = all.length;
  const out: PageWord[] = [];
  const seen = new Set<string>();
  for (const p of all) {
    const seg = segments[p.i];
    const m = seg && typeof p.from === 'number' && typeof p.to === 'number' ? wordSpan(seg.he, p.from, p.to) : null;
    if (!seg || !m) { no('bad position'); continue; }
    if (p.to - p.from > 5) { no('too long'); continue; }
    const aramaic = seg.he.slice(m.start, m.end);
    const n = normWord(aramaic);
    if (!n || seen.has(n)) { no('repeated'); continue; }
    const bare = n.replace(/^[וד]{1,2}/, '');
    if (masterNorm.some((w) => w === n || w === bare)) { no('core word'); continue; }
    seen.add(n);
    const level = p.level === 1 || p.level === 2 || p.level === 3 ? p.level : 3;
    out.push({
      aramaic,
      english: typeof p.english === 'string' ? p.english : '',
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

// ---------- 3. core words: longest expression first, never inside a name ----------
const NAME_AFTER = new Set(['זוטרא', 'עוקבא', 'שמואל', 'בר', 'בריה', 'קשישא', 'ינוקא'].map(normWord));
/** True when the occurrence is part of a longer core expression found on the page, or of a name (מר זוטרא). */
export function shadowed(he: string, m: Match, word: string, others: { he: string; m: Match; word: string }[]): boolean {
  const len = normWord(word).split(' ').length;
  for (const o of others) {
    if (o.he !== he || o.word === word) continue;
    if (normWord(o.word).split(' ').length > len && o.m.start <= m.start && o.m.end >= m.end) return true;
  }
  // core word 113 is Aramaic אַתְּ "you", not the Hebrew object marker אֶת
  if (normWord(word) === normWord('את') && he.slice(m.start, m.end).includes('\u05B6')) return true;
  if (normWord(word) === normWord('מר')) {
    const next = he.slice(m.end).trim().split(/\s+/)[0] ?? '';
    if (NAME_AFTER.has(normWord(next))) return true;
  }
  return false;
}

// ---------- 4. closed sense list (draft) for the core words ----------
export type Sense = { id: string; gloss: string; when: string; examples?: string[] };
export type CoreSenses = Record<string, { he: string; senses: Sense[]; approved: boolean }>;
/** Number of a Core card: lx:N = Lexique 500 (method v4 since 2026-12-15), m:N = the old 200-word list. */
export const coreNOf = (id: string) => Number(id.startsWith('lx:') ? id.slice(3) : id.slice(2));
export function loadSenses(): CoreSenses {
  try {
    // the reviewed Lexique 500 (scripts/core-reviewed.ts): approved meanings only, each with its Gemara sentence
    const file = process.env.CORE_LIST === 'mots' ? 'core-senses.json' : 'core-senses-lexique.json';
    return JSON.parse(fs.readFileSync(path.join(PRIVATE, 'results', file), 'utf8')) as CoreSenses;
  } catch {
    return {};
  }
}

// ---------- 4. plain meaning, blind to ArtScroll ----------
export type Refine = { i: number; sense?: string | null; plain?: string | null; literal_ok?: boolean; evidence?: string };
export function refinePrompt(cards: { i: number; e: WordEntry; heb: string; jas: string; senses?: Sense[] }[]): string {
  const data = cards.map(({ i, e, heb, jas, senses }) => {
    const p = shortPhrase(e.sentenceHe, e.hlStart, e.hlEnd);
    return {
      i,
      aramaic_phrase: markOccurrence(e.sentenceHe.slice(p.start, p.end), e.hlStart - p.start, e.hlEnd - p.start),
      english_section: boldOnlyHtml(e.sentenceEnHtml).slice(0, 2500),
      literal_meaning: e.meaningEn,
      steinsaltz_hebrew: heb.slice(0, 900),
      jastrow: jas.slice(0, 900),
      senses: senses?.map((s) => `${s.id}: ${s.gloss} — ${s.when}`),
    };
  });
  return `You check study cards of the Gemara. For each item, the expression marked ⟦ ⟧ has a "literal_meaning" copied from Sefaria's English (Steinsaltz; literal translation in <b>bold</b>, explanation in plain text). You also get Steinsaltz's modern Hebrew explanation of that segment and Jastrow's dictionary entry.

Decide whether the literal meaning, read alone on a card, teaches the right meaning of the expression HERE.
- "literal_ok": true if a student reading only that meaning would understand the expression correctly here. It is false when it: drops a negation (לא, אין, אינה…), drops a pronoun the Aramaic has (לֵיהּ = "to him"), is cut off ("taught us an unattributed"), copies an explanation instead of a translation ("The Gemara answers" for אֲמַר לֵיהּ), renders an idiom word for word so the sense is lost ("it seems well" for שַׁפִּיר דָּמֵי = it is permitted), or gives a sense that does not fit this sentence.
- If "literal_meaning" is empty (no translation could be found), literal_ok is false and "plain" is required.
- "plain": ONLY when literal_ok is false: the correct meaning here, in plain English, at most 8 words, in your own words. Translate ONLY the marked words: do not add the words around them (for מַאי give "what…?", not "what is the verse"; for אִי הָכִי give "if so", not what follows), and add no comment in brackets except the literal reading of an idiom: "it is permitted (lit. it seems well)". Never add a name. Otherwise null.
- "sense": for items that have "senses", the id of the sense that applies here (always give it). Otherwise null.
- "evidence": one short line saying what supports your answer (the Hebrew explanation, Jastrow, the bold, the grammar).
Never use or imitate any other published translation; rely only on what is given and on the Aramaic itself.

Reply only with a JSON array: [{"i": 0, "literal_ok": true, "plain": null, "sense": null, "evidence": "..."}]

${JSON.stringify(data, null, 1)}`;
}

// ---------- 5. code checks (free) ----------
const NEG_AR = new Set(['לא', 'ולא', 'דלא', 'אין', 'ואין', 'אינה', 'אינו', 'אינן', 'אינם', 'לית', 'ליתא', 'אל'].map(normWord));
const NEG_EN = /\b(not|no|never|nothing|none|cannot|neither|nor|without|prohibited|forbidden|only|prohibition|unless|rather than|except)\b|n't\b|\bun[a-z]{3,}|\b(in|im|ir|il|dis|non)-?[a-z]{4,}(ed|able|ible|ent|ant|ful|ar)\b/i;
const PRONOUN_EN = /\b(him|her|it|them|this|that|he|she|they|one|his|its|their|himself|herself|itself)\b|\bto [A-Z]/i;
const FUNCTION_WORD = new Set(['משום', 'כי', 'או', 'מאי', 'אלא', 'והא', 'הא', 'דהא', 'איתיביה', 'ואי', 'אי', 'מפני'].map(normWord));
const lettersOnly = (t: string) => t.replace(/\(lit\.[^)]*\)/g, '').replace(/[^A-Za-z' ]+/g, ' ').trim().split(/\s+/).filter(Boolean);
const DANGLING = /\b(a|an|the|of|to|than|with|and|or|that|which|for|from|by|in|on|at|as|his|her|its|their|our|your|my)$/i;
export function codeChecks(aramaic: string, meaning: string, literal?: string): string[] {
  const fail: string[] = [];
  const raw = aramaic.split(/\s+/);
  const words = normWord(aramaic).split(' ');
  // אִין (with hiriq) is "yes", not a negation
  const neg = words.some((w, k) => NEG_AR.has(w) && !(w === normWord('אין') && /^[\u05D0]\u05B4/.test(raw[k] ?? '')));
  if (neg && !NEG_EN.test(meaning)) fail.push('negation lost');
  if (words.some((w) => w === normWord('ליה') || w === normWord('לה')) && !PRONOUN_EN.test(meaning)) fail.push('pronoun lost (לֵיהּ)');
  if (!(words.length === 1 && FUNCTION_WORD.has(words[0])) && DANGLING.test(meaning.replace(/[\s,.;:!?)\]]+$/, ''))) fail.push('cut mid-phrase');
  if (/^(the gemara|the mishna|the tanna|the baraita)\b/i.test(meaning) && !/גמרא|משנה|מתני|תנא|ברייתא/.test(normWord(aramaic))) fail.push('explanation, not translation');
  // the plain line says much more than the expression (it took in the words around it, or a comment)
  if (literal !== undefined && meaning !== literal && words.length <= 2) {
    const n = lettersOnly(meaning).length;
    if (n > Math.max(3 * words.length + 2, lettersOnly(literal).length + 3)) fail.push('wider than the expression');
  }
  if (words[0] === normWord('אבל') && !/\b(but|however|yet|whereas)\b/i.test(meaning)) fail.push('word lost (אֲבָל = but)');
  if (/^ו?הא?אמר$|^והאמרי$/.test(words[0] ?? '') && !/\b(say|said|says|stated|taught)\b/i.test(meaning)) fail.push('word lost (אָמַר = said)');
  if (normWord(aramaic).includes(normWord('הכי קאמר')) && !/\bmean/i.test(meaning)) fail.push('idiom taken literally (הכי קאמר = this is what he means)');
  if (/\((objection|challenge|question|answer|introduces|asks|from a source)[^)]*\)/i.test(meaning)) fail.push('comment in the meaning');
  return fail;
}

// ---------- 1/6. ArtScroll (private): text of the amud, read twice ----------
export type ArtPage = { readA: string; readB: string; agreement: number };
const nextAmud = (d: string) => (d.endsWith('a') ? d.slice(0, -1) + 'b' : `${parseInt(d, 10) + 1}a`);
const prevAmud = (d: string) => (d.endsWith('b') ? d.slice(0, -1) + 'a' : parseInt(d, 10) > 2 ? `${parseInt(d, 10) - 1}b` : null);
export function artscroll(tractate: string, daf: string): ArtPage | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(ART_DIR, tractate.replace(/ /g, '_'), `${daf}.json`), 'utf8')) as ArtPage;
  } catch {
    return null;
  }
}
const clean = (t: string) => t.replace(/[^\S\n]+/g, ' ').replace(/\n{2,}/g, '\n').trim();

export type ArtVerdict = { i: number; verdict: 'agree' | 'close' | 'disagree' | 'not_found'; issue?: string | null; artscroll_sense?: string | null };
export function artCheckPrompt(art: ArtPage, cards: { i: number; e: WordEntry; meaning: string }[]): string {
  const data = cards.map(({ i, e, meaning }) => {
    const p = shortPhrase(e.sentenceHe, e.hlStart, e.hlEnd);
    return { i, segment: e.ref.split(':').pop(), aramaic_phrase: markOccurrence(e.sentenceHe.slice(p.start, p.end), e.hlStart - p.start, e.hlEnd - p.start), card_meaning: meaning };
  });
  return `You are the independent checker of study cards of the Gemara. Below is the ArtScroll (Schottenstein) English of one amud, read by OCR from a screen recording (twice, with different settings). It explains the Gemara phrase by phrase: an Aramaic/Hebrew phrase in bold, then its English. The OCR garbles most Hebrew letters and some English; read through the noise. Read B is a second reading of the same page, to resolve doubtful words.

For each card, find where ArtScroll explains the marked expression (the cards are in the order of the daf; "segment" is Sefaria's segment number) and grade the card's meaning against ArtScroll's understanding of that expression at that place:
- "agree": same meaning (different wording is fine);
- "close": right sense, but the card's wording is incomplete or misleading for a learner;
- "disagree": the card teaches a different meaning (check above all: a lost negation, a lost pronoun, wrong scope, a phrase cut off, an idiom taken literally, an explanation instead of a translation);
A card must translate the marked words only: if its meaning also covers words outside the marks (the next phrase, the subject, the topic of the passage), it is at best "close" with issue "scope", even when ArtScroll's sense of the whole passage matches.
- "not_found": you cannot find this place in the text.
Give "issue" (negation|pronoun|scope|truncation|literal|sense|other) for close/disagree, and "artscroll_sense": ArtScroll's meaning in your own words, at most 8 words (never copy its sentences).

Reply only with a JSON array: [{"i": 0, "verdict": "agree", "issue": null, "artscroll_sense": "..."}]

ArtScroll, read A:
${clean(art.readA).slice(0, 48000)}

ArtScroll, read B:
${clean(art.readB).slice(0, art.readA.length > 24000 ? 12000 : 30000)}

Cards:
${JSON.stringify(data, null, 1)}`;
}

// ---------- 7. hard cases: two judges, each blind to the card and to the other judge ----------
export type JudgeAnswer = { i: number; meaning: string; literal?: string | null };
export function judgePrompt(art: ArtPage | null, cases: { i: number; e: WordEntry; heb: string; jas: string }[]): string {
  const data = cases.map(({ i, e, heb, jas }) => {
    const p = shortPhrase(e.sentenceHe, e.hlStart, e.hlEnd);
    return {
      i,
      segment: e.ref.split(':').pop(),
      aramaic_phrase: markOccurrence(e.sentenceHe.slice(p.start, p.end), e.hlStart - p.start, e.hlEnd - p.start),
      sefaria_english: boldOnlyHtml(e.sentenceEnHtml).slice(0, 2000),
      steinsaltz_hebrew: heb.slice(0, 900),
      jastrow: jas.slice(0, 700),
    };
  });
  return `You are an expert in Talmudic Aramaic. For each item, give the meaning of the expression marked ⟦ ⟧ in this sentence, as it should appear on a study card: plain English, at most 8 words, your own words, complete (keep negations and pronouns), no names. Translate ONLY the marked words: leave out the words around them (the subject, the next phrase, the topic of the passage) and add no explanation in brackets. For an idiom add the literal reading in "literal".
You have Sefaria's English (Steinsaltz: bold = literal, plain = explanation), Steinsaltz's modern Hebrew, Jastrow's entry${art ? ', and the ArtScroll English of the amud read by OCR (noisy; ArtScroll explains phrase by phrase)' : ''}. Weigh them; where they differ, decide from the Aramaic.

Reply only with a JSON array: [{"i": 0, "meaning": "...", "literal": null}]

Items:
${JSON.stringify(data, null, 1)}
${art ? `\nArtScroll (OCR):\n${clean(art.readA).slice(0, 12000)}` : ''}`;
}

/** Do two meanings say the same thing here? One cheap call for all pairs of a page. */
export function samePrompt(pairs: { i: number; aramaic: string; a: string; b: string }[]): string {
  return `For each item, say whether meanings A and B of the Aramaic expression say the same thing (same sense, same negation, same scope; wording may differ). Reply only with a JSON array: [{"i": 0, "same": true}]

${JSON.stringify(pairs, null, 1)}`;
}
export const readSame = (raw: string) => new Map(parseJSONArray<{ i: number; same: boolean }>(raw).map((x) => [x.i, !!x.same]));

// ---------- the v4 layer on one page ----------
export type V4Card = WordEntry & {
  literalEn: string;
  plainEn?: string;
  sense?: string;
  evidence?: string;
  checks?: string[];
  as?: ArtVerdict['verdict'];
  asIssue?: string | null;
  asSense?: string | null;
  judges?: [string, string];
  status: 'auto' | 'settled' | 'owner';
  why?: string;
};

export async function v4Page(
  pageRef: string,
  entries: WordEntry[],
  ctx: { ask: Ask; heb: (ref: string) => Promise<string>; jas: (term: string, ref: string) => Promise<string>; senses: CoreSenses; log: (m: string) => void },
): Promise<V4Card[]> {
  const i = pageRef.lastIndexOf(' ');
  const [tractate, daf] = [pageRef.slice(0, i), pageRef.slice(i + 1)];
  const cards: V4Card[] = entries.map((e) => ({ ...e, literalEn: e.meaningEn, status: 'owner' }));
  const heb = await Promise.all(cards.map((c) => ctx.heb(c.ref)));
  const jas = await Promise.all(cards.map((c) => ctx.jas(c.he, c.ref)));
  // 4. plain meaning and sense (blind to ArtScroll)
  for (let k = 0; k < cards.length; k += 12) {
    const part = cards.slice(k, k + 12).map((c, j) => {
      const n = c.id.startsWith('m:') || c.id.startsWith('lx:') ? coreNOf(c.id) : NaN;
      return { i: k + j, e: c, heb: heb[k + j], jas: jas[k + j], senses: Number.isFinite(n) ? ctx.senses[n]?.senses : undefined };
    });
    try {
      for (const r of parseJSONArray<Refine>(await ctx.ask(refinePrompt(part), 6000, undefined, 'meaning-plain'))) {
        const c = cards[r.i];
        if (!c) continue;
        if (typeof r.sense === 'string') c.sense = r.sense;
        if (typeof r.evidence === 'string') c.evidence = r.evidence;
        if (r.literal_ok === false && typeof r.plain === 'string' && r.plain.trim()) c.plainEn = r.plain.trim();
      }
    } catch (e) {
      ctx.log(`${pageRef}: plain meanings skipped for items ${k}+ (${(e as Error).message})`);
    }
  }
  const meaning = (c: V4Card) => c.plainEn ?? c.literalEn;
  // 5. code checks
  for (const c of cards) {
    const f = codeChecks(c.he, meaning(c), c.literalEn);
    if (f.length) c.checks = f;
  }
  // 6. ArtScroll check of every card
  const art = artscroll(tractate, daf);
  if (art) {
    for (let k = 0; k < cards.length; k += 25) {
      const part = cards.slice(k, k + 25).map((c, j) => ({ i: k + j, e: c, meaning: meaning(c) }));
      try {
        for (const v of parseJSONArray<ArtVerdict>(await ctx.ask(artCheckPrompt(art, part), 6000, undefined, 'artscroll-check'))) {
          const c = cards[v.i];
          if (!c || !['agree', 'close', 'disagree', 'not_found'].includes(v.verdict)) continue;
          c.as = v.verdict;
          c.asIssue = v.issue ?? null;
          c.asSense = v.artscroll_sense ?? null;
        }
      } catch (e) {
        ctx.log(`${pageRef}: ArtScroll check failed for items ${k}+ (${(e as Error).message})`);
      }
    }
    // ArtScroll's pages don't line up exactly with the amud: a passage not found here may be on the neighbouring page
    const lost = cards.map((c, i) => ({ c, i })).filter(({ c }) => c.as === 'not_found' || c.as === undefined);
    for (const nb of lost.length ? [nextAmud(daf), prevAmud(daf)] : []) {
      const near = nb ? artscroll(tractate, nb) : null;
      const still = lost.filter(({ c }) => c.as === 'not_found' || c.as === undefined);
      if (!near || !still.length) continue;
      for (let k = 0; k < still.length; k += 25) {
        const part = still.slice(k, k + 25).map(({ c, i }) => ({ i, e: c, meaning: meaning(c) }));
        try {
          for (const v of parseJSONArray<ArtVerdict>(await ctx.ask(artCheckPrompt(near, part), 6000, undefined, 'artscroll-check'))) {
            const c = cards[v.i];
            if (!c || !['agree', 'close', 'disagree'].includes(v.verdict)) continue;
            c.as = v.verdict;
            c.asIssue = v.issue ?? null;
            c.asSense = v.artscroll_sense ?? null;
          }
        } catch (e) {
          ctx.log(`${pageRef}: ArtScroll check on ${nb} failed (${(e as Error).message})`);
        }
      }
    }
  } else ctx.log(`${pageRef}: no ArtScroll text — every card stays "owner"`);
  // auto-accept: code checks pass and ArtScroll agrees
  const hard: number[] = [];
  cards.forEach((c, k) => {
    if (!c.checks && c.as === 'agree') {
      c.status = 'auto';
      c.why = c.plainEn ? 'plain meaning confirmed by ArtScroll' : 'literal meaning confirmed by ArtScroll';
    } else hard.push(k);
  });
  // 7. two judges, blind to the card and to each other
  if (hard.length) {
    const cases = hard.map((k) => ({ i: k, e: cards[k], heb: heb[k], jas: jas[k] }));
    const answers: Map<number, string>[] = [new Map(), new Map()];
    for (const [j, model] of [JUDGE1, JUDGE2].entries()) {
      for (let k = 0; k < cases.length; k += 15) {
        try {
          for (const a of parseJSONArray<JudgeAnswer>(await ctx.ask(judgePrompt(art, cases.slice(k, k + 15)), 4000, model, `judge-${j + 1}`))) {
            if (typeof a.meaning === 'string' && a.meaning.trim()) answers[j].set(a.i, a.literal ? `${a.meaning.trim()} (lit. ${a.literal})` : a.meaning.trim());
          }
        } catch (e) {
          ctx.log(`${pageRef}: judge ${j + 1} failed (${(e as Error).message})`);
        }
      }
    }
    const pairs = hard.filter((k) => answers[0].has(k) && answers[1].has(k));
    const sameJ = pairs.length ? readSame(await ctx.ask(samePrompt(pairs.map((k) => ({ i: k, aramaic: cards[k].he, a: answers[0].get(k)!, b: answers[1].get(k)! }))), 3000, undefined, 'compare')) : new Map();
    const agreed = pairs.filter((k) => sameJ.get(k));
    const sameC = agreed.length ? readSame(await ctx.ask(samePrompt(agreed.map((k) => ({ i: k, aramaic: cards[k].he, a: meaning(cards[k]), b: answers[0].get(k)! }))), 3000, undefined, 'compare')) : new Map();
    for (const k of hard) {
      const c = cards[k];
      const a = answers[0].get(k);
      const b = answers[1].get(k);
      if (a && b) c.judges = [a, b];
      if (a && b && sameJ.get(k)) {
        c.status = 'settled';
        const flagged = !!c.checks || c.as === 'close' || c.as === 'disagree';
        if (!sameC.get(k) || flagged) {
          // take the judges' wording that passes the free checks (not wider than the expression, no comments, nothing lost)
          const ok = [a, b].find((x) => codeChecks(c.he, x, c.literalEn).length === 0);
          if (ok) {
            c.plainEn = ok;
            c.why = !sameC.get(k) ? 'judges agree on a different meaning' : "card was flagged; judges' wording used";
          } else {
            c.status = 'owner';
            c.why = "judges agree, but their wording fails the checks: " + codeChecks(c.he, a, c.literalEn).join(', ');
          }
        } else c.why = 'judges agree with the card';
      } else {
        c.status = 'owner';
        c.why = a && b ? 'judges disagree' : 'no judge answer';
      }
    }
  }
  for (const c of cards) c.meaningEn = meaning(c);
  return cards.filter((c) => c.meaningEn.trim());
}
