// Statistical aligner: which English words go with which Aramaic words, learnt by counting over the whole Bavli
// (Aramaic and the BOLD of Sefaria's English only, i.e. Steinsaltz's literal translation, without his explanations).
// No AI, no cost per run. It is an independent vote: it never changes a meaning, it only sends doubtful cards to
// the review (an English word of the meaning that belongs to a neighbouring word, or a word of the expression
// left out of the meaning).
import { normWord } from '../src/lib/hebrew';
import { boldRuns, phraseWords, richText } from '../src/lib/shared';
import type { Occurrences, OccSeg } from './corpus';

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
const content = (s: string) => tokens(s).filter((w) => !STOP.has(w));

export type Aligner = {
  /** Evidence against a card's meaning, in plain words (empty when the aligner agrees or cannot tell). */
  check: (he: string, start: number, end: number, enHtml: string, meaning: string, phrase: string | null) => string[];
  stats: { checked: number; agree: number; disagree: number; unknown: number };
};

export function buildAligner(occ: Occurrences, log: (m: string) => void): Aligner {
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
  log(`Statistical aligner: ${segs.length.toLocaleString()} segments, ${df.size.toLocaleString()} English words (bold only), ${index.size.toLocaleString()} Aramaic word forms`);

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

  return { check, stats };
}
