// Statistical aligner: which English words go with which Aramaic words, learnt by counting over the whole Bavli
// (Aramaic and the BOLD of Sefaria's English only, i.e. Steinsaltz's literal translation, without his explanations).
// No AI, no cost per run. It is an independent vote: it never changes a meaning, it only sends doubtful cards to
// the review (an English word of the meaning that belongs to a neighbouring word, or a word of the expression
// left out of the meaning).
import { normWord } from '../src/lib/hebrew';
import { boldRuns, phraseWords, richText } from '../src/lib/shared';
import type { Occurrences, OccSeg } from './corpus';
import { stem } from './stem';

const STOP = new Set(
  ('a an the of to and or but in on at by for from with as is are was were be been it its this that these those he she they them his her their ' +
    'we us our you your i me my not no so if then than there here what which who whom whose when where why how one ones also even only just do does did ' +
    'has have had will would can could may might must shall should s t')
    .split(' '),
);
const MIN_SEGS = 5; // fewer examples than this: not enough to count on
const MAX_SEGS = 3000; // a very common word: a sample is enough
const MIN_SCORE = 0.15; // association (Dice) needed to give an English word to an Aramaic word

const tokens = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, "'")
    .split(/[^a-z']+/)
    .map((w) => w.replace(/^'+|'+$/g, ''))
    .filter((w) => w.length > 1);
const contentRaw = (s: string) => tokens(s).filter((w) => !STOP.has(w));

/** The agreed ✓✓ rule: is OUR reading of Sefaria's (Steinsaltz's) meaning confirmed by the counts? */
export type Confirm = {
  status: 'confirmed' | 'disagree' | 'unknown';
  n: number; // sentences of the word looked at
  share: number; // share of them where the aligner finds a clear match for the word
  lower: number; // credible minimum of that share (95% lower bound, Wilson)
  freq: number | null; // share of the word's sentences translated with the meaning's main English word
  reasons: string[];
};
/** 95% lower bound of a proportion (Wilson): few examples need a high share, many examples less. */
export function wilsonLower(k: number, n: number, z = 1.96): number {
  if (!n) return 0;
  const p = k / n;
  return (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
}
export const CONFIRM_MIN = Number(process.env.ALIGNER_CONFIRM_MIN || 0.6);

export type Aligner = {
  /** the English word (Sefaria's bold) the aligner links to the expression in this sentence, or null */
  rendering: (he: string, start: number, end: number, enHtml: string) => string | null;
  /** every bold English word of the sentence linked to the expression (strongest first), for the badge panel */
  linked: (he: string, start: number, end: number, enHtml: string) => string[];
  confirm: (he: string, start: number, end: number, enHtml: string, meaning: string, phrase: string | null) => Confirm;
  /** Evidence against a card's meaning, in plain words (empty when the aligner agrees or cannot tell). */
  check: (he: string, start: number, end: number, enHtml: string, meaning: string, phrase: string | null) => string[];
  stats: { checked: number; agree: number; disagree: number; unknown: number };
};

/** opts.stem: English word forms count as one word ("permit" = "permitted"); default from ALIGNER_STEM (off until tested). */
export function buildAligner(occ: Occurrences, log: (m: string) => void, opts: { stem?: boolean } = {}): Aligner {
  const STEM = opts.stem ?? process.env.ALIGNER_STEM === '1';
  const content = (s: string) => (STEM ? contentRaw(s).map(stem) : contentRaw(s));
  const segs: OccSeg[] = occ.tractates.flatMap((t) => t.segs);
  // English bold words of every segment, document frequencies, and an index Aramaic word → segments
  const bold: Set<string>[] = segs.map((s) => {
    const chars = richText(s.enHtml);
    const words = boldRuns(chars).map((r) => chars.slice(r.start, r.end).map((c) => c.c).join('')).join(' ');
    return new Set(content(words));
  });
  const df = new Map<string, number>();
  for (const b of bold) for (const w of b) df.set(w, (df.get(w) ?? 0) + 1);
  const index = new Map<string, number[]>();
  segs.forEach((s, i) => {
    for (const w of new Set(s.norm.trim().split(' '))) {
      if (!w) continue;
      let l = index.get(w);
      if (!l) index.set(w, (l = []));
      l.push(i);
    }
  });
  log(`Statistical aligner${STEM ? ' (word forms grouped)' : ''}: ${segs.length.toLocaleString()} segments, ${df.size.toLocaleString()} English words (bold only), ${index.size.toLocaleString()} Aramaic word forms`);

  /** Segments containing an Aramaic term (one or several words, vowels ignored): all of them, and an even sample. */
  const segsOf = (term: string): { all: number; sample: number[] } => {
    const t = normWord(term);
    const ws = t.split(' ').filter(Boolean);
    if (!ws.length) return { all: 0, sample: [] };
    const lists = ws.map((w) => index.get(w) ?? []);
    let hits = lists.reduce((a, b) => (a.length <= b.length ? a : b));
    if (ws.length > 1) {
      const sets = lists.map((l) => new Set(l));
      hits = hits.filter((i) => sets.every((s) => s.has(i)) && segs[i].norm.includes(` ${t} `));
    }
    if (hits.length <= MAX_SEGS) return { all: hits.length, sample: hits };
    const step = hits.length / MAX_SEGS;
    return { all: hits.length, sample: Array.from({ length: MAX_SEGS }, (_, k) => hits[Math.floor(k * step)]) };
  };

  /** Association of an Aramaic term with each English bold word: Dice = 2 × together ÷ (term segments + word segments). */
  const cache = new Map<string, Map<string, number> | null>();
  const assoc = (term: string): Map<string, number> | null => {
    const key = normWord(term);
    if (cache.has(key)) return cache.get(key)!;
    const { all, sample } = segsOf(term);
    let out: Map<string, number> | null = null;
    if (all >= MIN_SEGS) {
      const count = new Map<string, number>();
      for (const i of sample) for (const w of bold[i]) count.set(w, (count.get(w) ?? 0) + 1);
      const scale = all / sample.length; // a sample stands for all the segments of the term
      out = new Map();
      for (const [w, c] of count) {
        if (c < 2) continue;
        out.set(w, (2 * c * scale) / (all + (df.get(w) ?? c)));
      }
    }
    cache.set(key, out);
    return out;
  };

  const stats = { checked: 0, agree: 0, disagree: 0, unknown: 0 };

  const check: Aligner['check'] = (he, start, end, enHtml, meaning, phrase) => {
    stats.checked++;
    const pw = phraseWords(he, start, end);
    const T = new Set(pw.target);
    const expr = he.slice(start, end);
    const mine = assoc(expr);
    if (!mine) {
      stats.unknown++;
      return [];
    }
    // the other words of the phrase compete for the English words (a repeat of a word of the expression does not)
    const own = new Set(pw.words.filter((_, k) => T.has(k)).map((w) => normWord(w)));
    const others = pw.words.map((w, k) => (T.has(k) || own.has(normWord(w)) ? null : { w: w.replace(/[^א-ת֑-ׇ ]/g, ''), a: assoc(w) }));
    // English words to give out: the bold of the phrase's translation (else of the whole section)
    const chars = richText(enHtml);
    const boldText = boldRuns(chars).map((r) => chars.slice(r.start, r.end).map((c) => c.c).join('')).join(' ');
    const pool = new Set(content(phrase ?? boldText).filter((w) => content(boldText).includes(w)));
    const owner = (w: string): { who: string | null; score: number; mineScore: number } => {
      const ms = mine.get(w) ?? 0;
      let best: { who: string | null; score: number } = { who: null, score: ms };
      for (const o of others) {
        const s = o?.a?.get(w) ?? 0;
        if (o && s > 0 && s >= best.score) best = { who: o.w, score: s }; // a tie goes to the neighbour
      }
      return { ...best, mineScore: ms };
    };
    const reasons: string[] = [];
    const inMeaning = new Set(content(meaning));
    // a word of the meaning that clearly belongs to a neighbouring word
    for (const w of inMeaning) {
      const o = owner(w);
      if (o.who && o.score >= MIN_SCORE && o.score > 1.5 * o.mineScore) reasons.push(`the statistical aligner links “${w}” to the neighbouring word ${o.who}, not to the expression`);
    }
    // a word just around the meaning, strongly tied to the expression, but left out of it ("What is" … "difference")
    const text = (phrase ?? boldText).toLowerCase();
    const at = text.indexOf(meaning.toLowerCase().split(' … ')[0]);
    const near = new Set(at < 0 ? [] : content(text.slice(Math.max(0, at - 25), at + meaning.length + 40)));
    for (const w of pool) {
      if (!near.has(w)) continue;
      if (inMeaning.has(w)) continue;
      const o = owner(w);
      if (!o.who && o.mineScore >= 2 * MIN_SCORE) reasons.push(`the statistical aligner links “${w}” to the expression, but it is not in the meaning`);
    }
    if (reasons.length) stats.disagree++;
    else stats.agree++;
    return reasons.slice(0, 3);
  };

  /** reliability of the aligner for a term: in how many of its sentences does one of its own English words appear in bold */
  const reliable = new Map<string, { n: number; k: number }>();
  const reliability = (expr: string) => {
    const key = normWord(expr);
    if (reliable.has(key)) return reliable.get(key)!;
    const mine = assoc(expr);
    const { sample } = segsOf(expr);
    const take = sample.length > 400 ? sample.filter((_, k) => k % Math.ceil(sample.length / 400) === 0) : sample;
    let k = 0;
    if (mine) for (const i of take) if ([...bold[i]].some((w) => (mine.get(w) ?? 0) >= MIN_SCORE)) k++;
    const r = { n: mine ? take.length : 0, k };
    reliable.set(key, r);
    return r;
  };

  const rendering: Aligner['rendering'] = (he, start, end, enHtml) => {
    const mine = assoc(he.slice(start, end));
    if (!mine) return null;
    const chars = richText(enHtml);
    const words = content(boldRuns(chars).map((r) => chars.slice(r.start, r.end).map((c) => c.c).join('')).join(' '));
    // a word of the sentence that belongs more to a neighbouring Aramaic word ("said" for אמר next to מאי) is not it
    const pw = phraseWords(he, start, end);
    const T = new Set(pw.target);
    const own = new Set(pw.words.filter((_, k) => T.has(k)).map((w) => normWord(w)));
    const others = pw.words.filter((w, k) => !T.has(k) && !own.has(normWord(w))).map((w) => assoc(w));
    let best: string | null = null;
    for (const w of words) {
      const m = mine.get(w) ?? 0;
      if (m < MIN_SCORE || others.some((o) => (o?.get(w) ?? 0) >= m)) continue;
      if (!best || m > (mine.get(best) ?? 0)) best = w;
    }
    return best;
  };

  const linked: Aligner['linked'] = (he, start, end, enHtml) => {
    const mine = assoc(he.slice(start, end));
    if (!mine) return [];
    const chars = richText(enHtml);
    const words = content(boldRuns(chars).map((r) => chars.slice(r.start, r.end).map((c) => c.c).join('')).join(' '));
    const pw = phraseWords(he, start, end);
    const T = new Set(pw.target);
    const own = new Set(pw.words.filter((_, k) => T.has(k)).map((w) => normWord(w)));
    const others = pw.words.filter((w, k) => !T.has(k) && !own.has(normWord(w))).map((w) => assoc(w));
    const ok = [...new Set(words)].filter((w) => { const m = mine.get(w) ?? 0; return m >= MIN_SCORE && !others.some((o) => (o?.get(w) ?? 0) >= m); });
    return ok.sort((a, b) => (mine.get(b) ?? 0) - (mine.get(a) ?? 0));
  };

  const confirm: Aligner['confirm'] = (he, start, end, enHtml, meaning, phrase) => {
    const expr = he.slice(start, end);
    const mine = assoc(expr);
    const r = reliability(expr);
    const share = r.n ? r.k / r.n : 0;
    const lower = wilsonLower(r.k, r.n);
    const base = { n: r.n, share, lower, freq: null as number | null };
    if (!mine || lower < CONFIRM_MIN) return { ...base, status: 'unknown', reasons: [] };
    const objections = check(he, start, end, enHtml, meaning, phrase);
    if (objections.length) return { ...base, status: 'disagree', reasons: objections };
    // the meaning's own words: at least one strongly linked to the expression and to no neighbour more strongly
    const pw = phraseWords(he, start, end);
    const T = new Set(pw.target);
    const own = new Set(pw.words.filter((_, k) => T.has(k)).map((w) => normWord(w)));
    const others = pw.words.filter((w, k) => !T.has(k) && !own.has(normWord(w))).map((w) => assoc(w));
    const words = content(meaning).filter((w) => (mine.get(w) ?? 0) >= MIN_SCORE && others.every((o) => (o?.get(w) ?? 0) <= (mine.get(w) ?? 0)));
    if (!words.length) return { ...base, status: 'unknown', reasons: [] };
    const top = words.reduce((a, b) => ((mine.get(a) ?? 0) >= (mine.get(b) ?? 0) ? a : b));
    const { sample } = segsOf(expr);
    const freq = sample.length ? sample.filter((i) => bold[i].has(top)).length / sample.length : null;
    return { ...base, freq, status: 'confirmed', reasons: [] };
  };

  return { check, confirm, rendering, linked, stats };
}
