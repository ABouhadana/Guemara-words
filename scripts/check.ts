// Checks each card's meaning against other places in the Talmud (up to 10, at least 4) and, when in doubt,
// against Jastrow's dictionary (Sefaria). Used by the prepare script through the `review` hook of buildEntries.
import { normWord, findWord, stripHtml } from '../src/lib/hebrew';
import {
  boldOnlyHtml, Item, markOccurrence, parseJSONArray, plausibleLength, Resolved, Review, shortPhrase, verbatimIn,
} from '../src/lib/shared';
import { findOccurrences, Occurrences, OccSeg } from './corpus';
import type { Aligner } from './aligner';

export const MIN_PLACES = 4;
export const MAX_PLACES = 20;

/** Meanings found elsewhere, grouped: [{ m: label, n: places }], most frequent first. */
export type Stats = { n: number; groups: { m: string; n: number }[]; v?: number }; // v 2 = places after a negation left out

type Ctx = {
  ask: (prompt: string, maxTokens: number) => Promise<string>; // careful model (decisions)
  askCheap: (prompt: string, maxTokens: number) => Promise<string>; // fast model (other places)
  sefaria: <T>(url: string) => Promise<T>;
  occ: Occurrences | null;
  stats: Record<string, Stats>; // saved between runs (checks.json)
  log: (m: string) => void;
  report?: Report;
  aligner?: Aligner | null; // statistical aligner: an independent vote
};

/** What happened in this run, for diagnosis (report.json). */
export type Report = {
  places: Record<string, { found: number; answered?: number; kept?: number; rejected?: string[]; error?: string }>;
  decisions: Record<string, number>;
};

// ---------- comparing meanings ----------
const STOP = new Set(['a', 'an', 'the', 'is', 'are', 'it', 'this', 'that', 'of', 'to', 'and', 'he', 'they']);
export const normMeaning = (s: string) =>
  s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const stem = (w: string) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w);
const content = (s: string) => new Set(normMeaning(s).split(' ').filter((w) => w && !STOP.has(w)).map(stem));
const NEG = /\b(not|no|never|nothing|cannot)\b|n't\b/;

/**
 * Same meaning in other words: identical once normalized, or sharing most of their main words (simple stems).
 * A negation on one side only ("difficult" / "not difficult") or a much shorter meaning ("What is" /
 * "What is the practical difference between") counts as different.
 */
export function similar(a: string, b: string): boolean {
  const na = normMeaning(a);
  const nb = normMeaning(b);
  if (na === nb) return true;
  if (NEG.test(na) !== NEG.test(nb)) return false;
  const A = content(a);
  const B = content(b);
  if (!A.size || !B.size) return false;
  const inter = [...A].filter((w) => B.has(w)).length;
  const union = new Set([...A, ...B]).size;
  return inter / union >= 0.6;
}

export function group(meanings: string[]): Stats {
  const count = new Map<string, number>();
  for (const m of meanings) count.set(m, (count.get(m) ?? 0) + 1);
  const groups: { m: string; n: number; all: string[] }[] = [];
  for (const [m, n] of [...count.entries()].sort((a, b) => b[1] - a[1])) {
    const g = groups.find((x) => x.all.some((y) => similar(y, m)));
    if (g) {
      g.n += n;
      g.all.push(m);
    } else groups.push({ m, n, all: [m] });
  }
  return { n: meanings.length, groups: groups.sort((a, b) => b.n - a.n).map(({ m, n }) => ({ m, n })) };
}

// ---------- meanings at other places (fast model, many per call) ----------
function placesPrompt(items: { term: string; seg: OccSeg; start: number; end: number }[]): string {
  const data = items.map((x, i) => {
    const p = shortPhrase(x.seg.he, x.start, x.end, 4, 18);
    return { i, aramaic_phrase: markOccurrence(x.seg.he.slice(p.start, p.end), x.start - p.start, x.end - p.start), english: boldOnlyHtml(x.seg.enHtml) };
  });
  return `For each item, an Aramaic phrase of the Talmud Bavli marks an expression with ⟦ ⟧, and "english" is Sefaria's translation (William Davidson / Steinsaltz) of that passage: the literal translation is in <b>bold</b>, Steinsaltz's explanation in plain text.
Give "english": the EXACT words of the English that translate the marked expression, and nothing else: no proper name, no neighbouring word, no added subject. Translate the WHOLE expression: if its bold translation is interrupted by explanation, give the continuous passage from its first to its last word ("What is the practical difference between" for מַאי בֵּינַיְיְהוּ). If one bold piece also translates a neighbouring word, give only the words for the expression ("But didn't" for וְהָא in "But didn't you say"). Copy character for character without tags. If you cannot find it, use null.
Reply only with the JSON array, nothing before or after it, one short object per item: [{"i": 0, "english": "..."}]

${JSON.stringify(data, null, 1)}`;
}

const NEG_HE = new Set(['לא', 'לאו', 'ולא', 'ולאו']);
/** The expression is preceded by a negation that is not part of it. */
const negated = (he: string, start: number, term: string) =>
  !NEG_HE.has(normWord(term).split(' ')[0]) && NEG_HE.has(normWord(he.slice(0, start)).trim().split(' ').pop() ?? '');
/** "not difficult" vs "difficult": the same word with a negation from outside the expression, never an "Also often". */
const negationOf = (a: string, b: string) => {
  const strip = (x: string) => normMeaning(x).replace(/\b(not|no|there is no|is not|it is not)\b/g, ' ').replace(/\s+/g, ' ').trim();
  return NEG.test(normMeaning(a)) !== NEG.test(normMeaning(b)) && similar(strip(a), strip(b));
};
const differs = (usual: string, mine: string) => !similar(usual, mine) && !negationOf(usual, mine);

/** Saved before the negation rule: "difficult" and "not difficult" mixed for קַשְׁיָא (from לָא קַשְׁיָא): asked again. */
const mixesNegation = (key: string, st: Stats) =>
  !st.v && !NEG_HE.has(key.split(' ')[0]) && st.groups.some((g) => NEG.test(normMeaning(g.m))) && st.groups.some((g) => !NEG.test(normMeaning(g.m)));

type Place = { key: string; term: string; seg: OccSeg; start: number; end: number };

/** At other places Steinsaltz often expands a little ("What is the practical difference" for לְמַאי): a looser limit. */
const placeLength = (aramaic: string, english: string) =>
  english.split(/\s+/).filter(Boolean).length <= Math.max(7, 3 * (normWord(aramaic).split(' ').filter(Boolean).length || 1) + 3);

/** The other places of each term, asked 10 at a time (short replies, never cut), then grouped per term. */
async function placesStats(ctx: Ctx, terms: Map<string, { term: string; ref: string }>): Promise<void> {
  if (!ctx.occ) return;
  const places: Place[] = [];
  for (const [key, t] of terms) {
    const found: Place[] = [];
    for (const seg of findOccurrences(ctx.occ, t.term, t.ref, MAX_PLACES)) {
      const m = findWord(seg.he, t.term);
      // לא just before (לָא קַשְׁיָא for קַשְׁיָא) is another expression: its "not" would be counted as a meaning
      if (m && negated(seg.he, m.start, t.term)) continue;
      if (m) found.push({ key, term: t.term, seg, start: m.start, end: m.end });
    }
    if (ctx.report) ctx.report.places[key] = { found: found.length };
    if (!found.length) ctx.stats[key] = { n: 0, groups: [] };
    else places.push(...found);
  }
  const meanings = new Map<string, string[]>();
  const failed = new Set<string>();
  const chunks: Place[][] = [];
  for (let i = 0; i < places.length; i += 10) chunks.push(places.slice(i, i + 10));
  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        for (const p of parseJSONArray<{ i: number; english: string | null }>(await ctx.askCheap(placesPrompt(chunk), 6000))) {
          const x = chunk[p.i];
          if (!x) continue;
          const r = ctx.report?.places[x.key];
          if (r) r.answered = (r.answered ?? 0) + 1;
          if (typeof p.english !== 'string') continue;
          const v = verbatimIn(stripHtml(x.seg.enHtml), p.english, true);
          if (v && placeLength(x.seg.he.slice(x.start, x.end), v)) {
            meanings.set(x.key, [...(meanings.get(x.key) ?? []), v]);
            if (r) r.kept = (r.kept ?? 0) + 1;
          } else if (r && (r.rejected ?? []).length < 3) r.rejected = [...(r.rejected ?? []), `${p.english} | ${v ? 'too long' : 'not in the English'}`];
        }
      } catch (e) {
        ctx.log(`other places: ${(e as Error).message}`);
        for (const x of chunk) {
          failed.add(x.key);
          const r = ctx.report?.places[x.key];
          if (r) r.error = (e as Error).message.slice(0, 200);
        }
      }
    }),
  );
  for (const key of new Set(places.map((x) => x.key))) {
    if (failed.has(key)) continue; // asked again next time
    const m = meanings.get(key) ?? [];
    ctx.stats[key] = { ...(m.length ? group(m) : { n: 0, groups: [] }), v: 2 };
  }
}

// ---------- Jastrow (Sefaria's lexicon) ----------
const jastrowCache = new Map<string, Promise<string>>();
function defs(x: unknown, out: string[] = []): string[] {
  if (Array.isArray(x)) for (const y of x) defs(y, out);
  else if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
      if (k === 'definition' && typeof v === 'string') out.push(stripHtml(v));
      else defs(v, out);
    }
  }
  return out;
}
export function jastrow(ctx: Ctx, term: string, ref: string): Promise<string> {
  const k = `${normWord(term)}|${ref.split(':')[0]}`;
  let p = jastrowCache.get(k);
  if (!p) {
    p = ctx
      .sefaria<{ headword?: string; parent_lexicon?: string; content?: unknown }[]>(
        `/api/words/${encodeURIComponent(term.replace(/[?!.,:;]/g, ''))}?lookup_ref=${encodeURIComponent(ref)}`,
      )
      .then((list) =>
        (Array.isArray(list) ? list : [])
          .filter((e) => (e.parent_lexicon ?? '').includes('Jastrow'))
          .slice(0, 4)
          .map((e) => `${e.headword}: ${defs(e.content).join('; ')}`.slice(0, 900))
          .join('\n'),
      )
      .catch(() => '');
    jastrowCache.set(k, p);
  }
  return p;
}

// ---------- Steinsaltz's modern Hebrew (Sefaria): each Aramaic word with its Hebrew explanation ----------
const steinsaltzCache = new Map<string, Promise<string>>();
export function steinsaltz(ctx: Ctx, ref: string): Promise<string> {
  let p = steinsaltzCache.get(ref);
  if (!p) {
    const flat = (t: unknown): string[] => (typeof t === 'string' ? [t] : Array.isArray(t) ? t.flatMap(flat) : []);
    p = ctx
      .sefaria<{ versions?: { language?: string; text?: unknown }[] }>(`/api/v3/texts/${encodeURIComponent(`Steinsaltz on ${ref}`)}?version=hebrew`)
      .then((d) => stripHtml(flat(d.versions?.find((v) => v.language === 'he')?.text ?? d.versions?.[0]?.text).join(' ')).slice(0, 1500))
      .catch(() => '');
    steinsaltzCache.set(ref, p);
  }
  return p;
}

// ---------- decision on a doubtful card (careful model) ----------
type Verdict = { verdict?: string; meaning?: string | null; alternative?: string | null; jastrow?: boolean; other_sense?: boolean };

function decidePrompt(x: Item, f: Resolved, st: Stats | null, jas: string, heb: string): string {
  const p = shortPhrase(x.seg.he, x.match.start, x.match.end);
  const elsewhere = st?.n ? st.groups.slice(0, 4).map((g) => `"${g.m}" (${g.n} of ${st.n} places)`).join(', ') : 'not enough other places';
  return `A study card of the Gemara gives a meaning for the expression marked ⟦ ⟧ in this sentence. Check it.

Aramaic: ${markOccurrence(x.seg.he.slice(p.start, p.end), x.match.start - p.start, x.match.end - p.start)}
Sefaria's English of the section (William Davidson / Steinsaltz; literal translation in <b>bold</b>): ${boldOnlyHtml(x.seg.enHtml)}
Meaning on the card: "${f.meaning}"${f.cand ? `\nA second reading, built word by word from the bold pieces: "${f.cand.meaning}"` : ''}${f.suspect?.length ? `\nPossible problem: the meaning ${f.suspect.join('; ')}.` : ''}
Meaning at other places in the Talmud: ${elsewhere}
Jastrow's dictionary:
${jas || '(no entry found)'}
Steinsaltz's modern Hebrew translation and explanation of this section (each Aramaic word in bold, with its Hebrew meaning):
${heb || '(not found)'}

Decide:
- "here": the card's meaning is right for THIS sentence (the expression may simply mean something else here than usual);
- "error": the card's meaning is wrong (too long, too short, includes a name or a neighbouring word, wrong words). Then "meaning" = the EXACT words of the English above that translate the expression, copied character for character;
- "both": it cannot be settled: two meanings are possible here. Then "alternative" = the other possible meaning (a few words).${f.cand ? '\n- "second": the second reading is the right one (exactly as written).' : ''}
"jastrow": true if Jastrow's dictionary supports the meaning you keep for this sentence.
"other_sense": true if the meaning you keep is a really different sense from the most frequent meaning at other places (e.g. "Why" vs "What"), false if it is the same sense in other words.
The meaning must translate the expression only: no name, no word belonging to the word before or after it.
Reply only with the JSON object, nothing before or after it: {"verdict": "here|error|both${f.cand ? '|second' : ''}", "meaning": null, "alternative": null, "jastrow": false, "other_sense": false}`;
}

/** The first complete JSON object of a reply (any text around it is ignored). */
function firstObject(raw: string): unknown {
  for (let a = raw.indexOf('{'); a >= 0; a = raw.indexOf('{', a + 1)) {
    let depth = 0;
    let inStr = false;
    for (let i = a; i < raw.length; i++) {
      const c = raw[i];
      if (inStr) {
        if (c === '\\') i++;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        try {
          return JSON.parse(raw.slice(a, i + 1));
        } catch {
          break;
        }
      }
    }
  }
  return null;
}

async function decide(ctx: Ctx, x: Item, f: Resolved, st: Stats | null): Promise<Verdict | null> {
  const term = x.seg.he.slice(x.match.start, x.match.end);
  const [jas, heb] = await Promise.all([jastrow(ctx, term, x.seg.ref), steinsaltz(ctx, x.seg.ref)]);
  try {
    const raw = await ctx.ask(decidePrompt(x, f, st, jas, heb), 2000);
    return firstObject(raw) as Verdict | null;
  } catch (e) {
    ctx.log(`check of « ${term} » (${x.seg.ref}): ${(e as Error).message}`);
    return null;
  }
}

/**
 * The review hook: for each card, the meanings at other places (saved per term), then
 * - same as the usual meaning → nothing;
 * - a meaning also found at other places (2 or more, 20 %+) → kept, with "Also often: <usual>";
 * - otherwise, or when the card has a doubt (incomplete or too wide), Claude decides with Jastrow's dictionary:
 *   right here, an error (corrected from the sentence), or two possible meanings.
 */
export function makeReview(ctx: Ctx) {
  return async (items: Item[], found: (Resolved | null)[]): Promise<(Review | null)[]> => {
    // other places, once per term (saved between runs)
    const terms = new Map<string, { term: string; ref: string }>();
    items.forEach((x, i) => {
      if (!found[i]) return;
      const term = x.seg.he.slice(x.match.start, x.match.end);
      const k = normWord(term);
      if ((!ctx.stats[k] || mixesNegation(k, ctx.stats[k])) && !terms.has(k)) terms.set(k, { term, ref: x.seg.ref });
    });
    await placesStats(ctx, terms);
    return Promise.all(
      items.map(async (x, i): Promise<Review | null> => {
        const f0 = found[i];
        if (!f0) return null;
        // the statistical aligner's vote: its objections send the card to the review, with the evidence
        const al = ctx.aligner?.check(x.seg.he, x.match.start, x.match.end, x.seg.enHtml, f0.meaning, f0.phrase) ?? [];
        const f: Resolved = al.length ? { ...f0, suspect: [...(f0.suspect ?? []), ...al] } : f0;
        const st = ctx.stats[normWord(x.seg.he.slice(x.match.start, x.match.end))] ?? null;
        const doubt = !!f.cand || !!f.suspect?.length || f.warn.some((w) => w === 'partial' || w === 'wide');
        const many = !!st && st.n >= MIN_PLACES; // enough places to know the usual meaning
        const usual = many ? st!.groups[0] : null;
        const mine = st?.n ? st.groups.find((g) => similar(g.m, f.meaning)) : undefined;
        const also = (): Review => (usual && differs(usual.m, f.meaning) ? { alsoEn: usual.m, alsoN: [usual.n, st!.n] } : {});
        // 1 to 3 other places, all with the card's meaning: confirmed; one different: reviewed
        if (!doubt && st && st.n > 0 && !many && st.groups.length === 1 && mine) return null;
        if (!doubt && usual && mine === usual) return null;
        if (!doubt && usual && mine && mine.n >= 2 && mine.n / st!.n >= 0.2) return also();
        if (!doubt && (!st || st.n === 0) && !f.warn.some((w) => w === 'lexicon' || w === 'literal')) return null;
        const v = await decide(ctx, x, f, st);
        if (ctx.report) ctx.report.decisions[v?.verdict ?? 'none'] = (ctx.report.decisions[v?.verdict ?? 'none'] ?? 0) + 1;
        if (!v) return null;
        if (v.verdict === 'second' && f.cand) return { useCand: true, jastrow: !!v.jastrow };
        if (v.verdict === 'error' && typeof v.meaning === 'string') {
          const m = verbatimIn(x.seg.en, v.meaning);
          if (m && plausibleLength(x.seg.he.slice(x.match.start, x.match.end), m)) {
            const r: Review = { meaning: m, jastrow: !!v.jastrow };
            if (v.other_sense && usual && differs(usual.m, m)) Object.assign(r, { alsoEn: usual.m, alsoN: [usual.n, st!.n] });
            return r;
          }
        }
        if (v.verdict === 'both' || v.verdict === 'error') {
          const alt = typeof v.alternative === 'string' && v.alternative.trim() ? v.alternative.trim() : usual && differs(usual.m, f.meaning) ? usual.m : null;
          if (alt && alt.split(/\s+/).length <= 8 && !similar(alt, f.meaning)) return { altEn: alt, warn: ['two'], jastrow: false };
          return { ...also(), warn: ['two'] };
        }
        return { ...(v.other_sense ? also() : {}), jastrow: !!v.jastrow, clear: ['partial', 'wide', 'lexicon', 'literal'] };
      }),
    );
  };
}
