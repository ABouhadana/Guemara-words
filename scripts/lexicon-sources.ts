// Lexique 500: what each source says about every word, compared with the Lexique's English → lexicon-sources.json,
// read by the verification screen (agreeing sources as ✓ badges, other meanings to choose from).
//
// For each word, at the card's passage (public/data/lexicon.json, contexts[0]; a place on an amud read from the
// ArtScroll recordings comes first) and in general:
//   Sefaria (William Davidson English, literal in bold) · Steinsaltz's Hebrew · ArtScroll (that amud, OCR) ·
//   Jastrow (possible senses; a headword with the same letters but other vowels is another word and is left out) ·
//   Frank (only an entry with exactly the same letters AND vowels, from private/results/lexicon-frank.json).
// 1. ArtScroll (CLAUDE_MODEL, one call per amud): ArtScroll's meaning of each word at that place, with the exact words.
// 2. Comparison (JUDGE1_MODEL, a few words per call): per source, the same meaning as the Lexique, another meaning
//    here, or another meaning elsewhere; every source's claim must quote that source's own words.
// 3. Free checks: a quote not found in what the source really says → that source does not count for that meaning.
// Frank's wording is never copied into the output (its meanings are in our own words, with page and sense number).
//
// Env: ANTHROPIC_API_KEY, PRIVATE_DIR, CLAUDE_MODEL, JUDGE1_MODEL. Output: <PRIVATE>/results/lexicon-sources.json
import fs from 'node:fs';
import path from 'node:path';
import LEX from '../src/data/lexique-500.json';
import INFO from '../public/data/lexicon.json';
import { normWord, stripHtml } from '../src/lib/hebrew';
import { boldOnlyHtml, markOccurrence, shortPhrase } from '../src/lib/shared';
import type { LexInfo, LexSources, Proposal, SourceName } from '../src/lib/lexicon';
import { jastrow, steinsaltz } from './check';
import { artscroll, cacheGet, cachePut, countStep, PRIVATE, stepCost, steps } from './v4';

const KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const STRONG = process.env.JUDGE1_MODEL || 'claude-opus-5-5';
const ONLY = (process.env.LEX_WORDS || '').trim(); // e.g. "1-25" for a trial
const OUT = path.join(PRIVATE, 'results', 'lexicon-sources.json');
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Word = { n: number; he: string; en: string; fr: string };
type FrankEntry = { page: number; head: string; senses?: { n: number; en: string; he?: string | null }[]; grammar?: string | null; see?: string[]; explanation?: string | null };
type FrankWord = { status: 'match' | 'differs' | 'unclear' | 'none'; entries: FrankEntry[]; differs: { page: number; head: string }[] };

// ---------- Claude, cached in the private repo ----------
let active = 0;
const waiting: (() => void)[] = [];
async function ask(prompt: string, maxTokens: number, step: string, model: string): Promise<string> {
  const k = `${model}|${maxTokens}|${prompt}`;
  const hit = cacheGet<{ text: string }>('claude', k);
  if (hit) return countStep(step, model, true), hit.text;
  if (active >= 4) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
        signal: AbortSignal.timeout(300_000),
      }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }) as unknown as Response);
      if (res.ok) {
        const d = (await res.json()) as { content: { text?: string }[]; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number } };
        const text = d.content.map((c) => c.text ?? '').join('');
        countStep(step, model, false, d.usage?.input_tokens ?? 0, d.usage?.output_tokens ?? 0);
        if (d.stop_reason !== 'max_tokens') cachePut('claude', k, { text });
        return text;
      }
      const body = await res.text().catch(() => '');
      if (attempt >= 5 || [400, 401, 403, 404].includes(res.status)) throw new Error(`Claude ${res.status} ${body.slice(0, 200)}`);
      await sleep(10_000 * attempt);
    }
  } finally {
    active--;
    waiting.shift()?.();
  }
}
let last = 0;
async function sefaria<T>(url: string): Promise<T> {
  const hit = cacheGet<T>('sefaria', url);
  if (hit !== undefined) return hit;
  const w = last + 1000 - Date.now();
  if (w > 0) await sleep(w);
  last = Date.now();
  const res = await fetch('https://www.sefaria.org' + url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Sefaria ${res.status}`);
  const d = (await res.json()) as T;
  cachePut('sefaria', url, d);
  return d;
}
const ctx = { sefaria } as unknown as Parameters<typeof jastrow>[0];

const jsonArr = <T,>(t: string): T[] => {
  const m = t.match(/\[[\s\S]*\]/);
  try {
    return m ? (JSON.parse(m[0]) as T[]) : [];
  } catch {
    return [];
  }
};

// ---------- text helpers ----------
/** letters, vowels, dagesh, shin/sin dots only */
const vowelForm = (s: string) => s.normalize('NFC').replace(/[^ְ-ׇּׁׂא-ת ]/g, '').replace(/\s+/g, ' ').trim();
/** for checking a quote: no vowels, no punctuation, lower case, one space */
const flat = (s: string) =>
  stripHtml(s)
    .normalize('NFC')
    .replace(/[֑-ׇ]/g, '')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\p{L}\p{N}'"]+/gu, ' ')
    .toLowerCase()
    .trim();
const quoted = (quote: string, material: string) => {
  const q = flat(quote);
  return q.length >= 2 && flat(material || '').includes(q);
};
const amudOf = (ref: string) => {
  const m = ref.match(/^(.*) (\d+[ab])(?::\d+)?$/);
  return m ? { tractate: m[1], daf: m[2] } : null;
};
const ctxPhrase = (c: LexInfo['contexts'][number]) => {
  const p = shortPhrase(c.he, c.hlStart, c.hlEnd, 6, 18);
  return markOccurrence(c.he.slice(p.start, p.end), c.hlStart - p.start, c.hlEnd - p.start);
};
const clean = (t: string) => t.replace(/[^\S\n]+/g, ' ').replace(/\n{2,}/g, '\n').trim();

/** Jastrow lines, leaving out a headword with the same letters as the word but other vowels (another word). */
function jastrowFor(raw: string, term: string): string {
  const want = vowelForm(term);
  const letters = normWord(term);
  return raw
    .split('\n')
    .filter((line) => {
      const head = line.split(':')[0];
      const vf = vowelForm(head);
      const hasVowels = /[ְ-ּ]/.test(head);
      return !(hasVowels && normWord(head) === letters && vf !== want);
    })
    .join('\n')
    .slice(0, 1500);
}

// ---------- 1. ArtScroll at the card's place ----------
type ArtAnswer = { n: number; found: boolean; meaning?: string | null; quote?: string | null };
async function artscrollStep(words: { w: Word; c: LexInfo['contexts'][number] }[]): Promise<Map<number, ArtAnswer & { page: string }>> {
  const byAmud = new Map<string, typeof words>();
  for (const x of words) {
    const a = amudOf(x.c.ref);
    if (!a || !artscroll(a.tractate, a.daf)) continue;
    const k = `${a.tractate}|${a.daf}`;
    byAmud.set(k, [...(byAmud.get(k) ?? []), x]);
  }
  const out = new Map<number, ArtAnswer & { page: string }>();
  log(`ArtScroll: ${[...byAmud.values()].reduce((s, v) => s + v.length, 0)} words on ${byAmud.size} amudim`);
  await Promise.all(
    [...byAmud.entries()].map(async ([k, list]) => {
      const [tractate, daf] = k.split('|');
      const art = artscroll(tractate, daf)!;
      const items = list.map(({ w, c }) => ({ n: w.n, segment: c.ref.split(':').pop(), aramaic_phrase: ctxPhrase(c) }));
      const prompt = `Below is the ArtScroll (Schottenstein) English of one amud of the Talmud (${tractate} ${daf}), read by OCR from a screen recording, twice. ArtScroll explains the Gemara phrase by phrase: an Aramaic/Hebrew phrase in bold, then its English. The OCR garbles most Hebrew letters and some English; read through the noise.

For each item, find the place where ArtScroll translates the marked expression ⟦ ⟧ ("segment" is Sefaria's segment number; the items follow the order of the amud) and give:
- "found": false if you cannot find that place;
- "meaning": how ArtScroll renders the MARKED words only, in at most 8 words, as close to ArtScroll's own words as possible;
- "quote": ArtScroll's English for those words, copied EXACTLY from read A (or read B) as the OCR gives it, at most 15 words.
Reply only with a JSON array: [{"n": 1, "found": true, "meaning": "...", "quote": "..."}]

Items:
${JSON.stringify(items, null, 1)}

ArtScroll, read A:
${clean(art.readA).slice(0, 48000)}

ArtScroll, read B:
${clean(art.readB).slice(0, 24000)}`;
      try {
        for (const r of jsonArr<ArtAnswer>(await ask(prompt, 4000, 'lex-artscroll', MODEL))) {
          if (!list.some((x) => x.w.n === r.n)) continue;
          // the quote must really be in the OCR text
          const ok = !!r.found && !!r.quote && (quoted(r.quote, art.readA) || quoted(r.quote, art.readB));
          out.set(r.n, { ...r, found: ok, page: `${tractate} ${daf}` });
        }
      } catch (e) {
        log(`ArtScroll ${k}: ${(e as Error).message}`);
      }
    }),
  );
  return out;
}

// ---------- 2. comparison ----------
type Claim = { source: SourceName; evidence: string };
type Answer = { n: number; agree: Claim[]; same: { text: string; sources: Claim[] }[]; other: { text: string; ref?: string | null; sources: Claim[] }[] };

function comparePrompt(items: unknown[]): string {
  return `You compare the meaning given by a Talmud vocabulary list (the "Lexique") with what independent sources say, for each word below. The word appears in a main passage (Aramaic with the word marked ⟦ ⟧). The sources:
- "Sefaria": the William Davidson English of the main passage (Steinsaltz; the literal translation in <b>bold</b>, explanation in plain text) and of up to two other passages;
- "Steinsaltz HE": Steinsaltz's modern Hebrew of the main passage (each Aramaic word in bold followed by its Hebrew);
- "ArtScroll": ArtScroll's rendering of the word at the main passage (null if not available);
- "Jastrow": dictionary entries (possible senses only);
- "Frank": Frank's Practical Talmud Dictionary entry for exactly this word (numbered senses), or null.

For each word decide, source by source:
1. "agree": the source gives the Lexique's meaning for the marked word at the main passage (wording may differ; the Lexique may give several glosses, e.g. "What? Which?" agrees with "what"). A dictionary (Jastrow, Frank) agrees when one of its senses is the Lexique's meaning AND fits the main passage.
2. "same": the source gives a DIFFERENT meaning for the marked word at the main passage (a passage source), or a dictionary sense that fits the main passage clearly better than the Lexique's meaning. Group sources giving the same different meaning into one item.
3. "other": a real, distinct meaning of this word in another passage given here (Sefaria, with "ref") or a distinct sense of the dictionaries that the word really has in the Bavli ("ref": null). Leave out mere wording variants of the Lexique's meaning, senses of a different word, and obscure senses. At most 4 items.
Rules for "text" (the meaning to show on a study card): English, at most 8 words, translate ONLY the marked word(s) (not the subject or the next words), keep negations and pronouns, no explanation in brackets. Use your own words for Frank and Jastrow (never copy their wording); translate Steinsaltz's Hebrew into English.
Every claim needs "evidence": words copied EXACTLY from that source's material given below (Steinsaltz HE: the Hebrew words; ArtScroll: from its quote; Frank: from its sense; at most 15 words). A source with no material, or saying nothing about the word, is simply left out. Never use any source other than those given.

Reply only with a JSON array:
[{"n": 1, "agree": [{"source": "Sefaria", "evidence": "..."}], "same": [{"text": "...", "sources": [{"source": "ArtScroll", "evidence": "..."}]}], "other": [{"text": "...", "ref": "Shabbat 2a:3", "sources": [{"source": "Sefaria", "evidence": "..."}]}]}]

Words:
${JSON.stringify(items, null, 1)}`;
}

// ---------- main ----------
async function main() {
  if (!KEY) throw new Error('ANTHROPIC_API_KEY missing');
  const info = (INFO as unknown as { words: Record<string, LexInfo> }).words;
  const frankFile = path.join(PRIVATE, 'results', 'lexicon-frank.json');
  const frank: Record<string, FrankWord> = fs.existsSync(frankFile) ? JSON.parse(fs.readFileSync(frankFile, 'utf8')).words : {};
  if (!Object.keys(frank).length) log('lexicon-frank.json missing: Frank is not compared');
  let words = (LEX as { words: Word[] }).words;
  if (ONLY) {
    const [a, b] = ONLY.split('-').map(Number);
    words = words.filter((w) => w.n >= a && w.n <= (b || a));
  }
  const withCtx = words.filter((w) => info[w.n]?.contexts?.length).map((w) => ({ w, c: info[w.n].contexts[0] }));
  log(`${words.length} words, ${withCtx.length} with a passage`);

  const art = await artscrollStep(withCtx);

  // the other sources, fetched once (cached)
  const material = new Map<number, Record<string, unknown>>();
  const raw = new Map<number, Record<string, string>>(); // for the quote checks
  for (const { w, c } of withCtx) {
    const term = w.he.replace(/[?!]/g, '').trim();
    const [jas, heb] = await Promise.all([jastrow(ctx, term, c.ref).catch(() => ''), steinsaltz(ctx, c.ref).catch(() => '')]);
    const j = jastrowFor(jas, term);
    const a = art.get(w.n);
    const f = frank[w.n];
    const fr = f?.status === 'match' ? f.entries.map((e) => ({ page: e.page, headword: e.head, grammar: e.grammar ?? null, senses: (e.senses ?? []).map((s) => ({ n: s.n, en: s.en, he: s.he ?? null })), see: e.see ?? [] })) : null;
    const others = info[w.n].contexts.slice(1).map((o) => ({ ref: o.ref, aramaic: ctxPhrase(o), sefaria_english: o.enHtml.slice(0, 900) }));
    material.set(w.n, {
      n: w.n,
      word: w.he,
      lexique_meaning: w.en,
      main_passage: { ref: c.ref, aramaic: ctxPhrase(c), sefaria_english: c.enHtml.slice(0, 1500) },
      steinsaltz_hebrew: heb || null,
      artscroll: a?.found ? { meaning: a.meaning, quote: a.quote } : null,
      jastrow: j || null,
      frank: fr,
      other_passages: others,
    });
    raw.set(w.n, {
      Sefaria: [c.enHtml, ...info[w.n].contexts.slice(1).map((o) => o.enHtml)].join(' | '),
      'Steinsaltz HE': heb,
      ArtScroll: a?.found ? `${a.quote} ${a.meaning}` : '',
      Jastrow: j,
      Frank: fr ? JSON.stringify(fr) : '',
    });
  }

  // what each source said, kept for the audit (private)
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(path.join(path.dirname(OUT), 'lexicon-materials.json'), JSON.stringify(Object.fromEntries(material), null, 1));
  const ids = [...material.keys()];
  const answers = new Map<number, Answer>();
  const batches: number[][] = [];
  for (let k = 0; k < ids.length; k += 4) batches.push(ids.slice(k, k + 4));
  let done = 0;
  await Promise.all(
    batches.map(async (b) => {
      try {
        for (const r of jsonArr<Answer>(await ask(comparePrompt(b.map((n) => material.get(n))), 6000, 'lex-compare', STRONG))) if (b.includes(r.n)) answers.set(r.n, r);
      } catch (e) {
        log(`compare ${b.join(',')}: ${(e as Error).message}`);
      }
      if (++done % 20 === 0) log(`compared ${done}/${batches.length} batches`);
    }),
  );

  // 3. free checks and the file for the screen
  const out: Record<string, LexSources> = {};
  const report = { words: 0, agreeAll: 0, differ: 0, noAnswer: [] as number[], rejected: [] as { n: number; source: string; evidence: string }[] };
  const PASSAGE: SourceName[] = ['Sefaria', 'Steinsaltz HE', 'ArtScroll'];
  for (const n of ids) {
    const r = answers.get(n);
    const mat = raw.get(n)!;
    const checked = (Object.keys(mat) as SourceName[]).filter((s) => mat[s]);
    if (!r) {
      report.noAnswer.push(n);
      continue;
    }
    const ok = (c: Claim) => {
      const good = !!c && checked.includes(c.source) && !!c.evidence && quoted(c.evidence, mat[c.source]);
      if (c && !good) report.rejected.push({ n, source: c.source, evidence: c.evidence });
      return good;
    };
    const c0 = info[n].contexts[0];
    const a = art.get(n);
    const frankEntry = frank[n]?.entries?.[0];
    const srcText = (cl: Claim) =>
      cl.source === 'ArtScroll' ? a?.quote ?? undefined : cl.source === 'Steinsaltz HE' || cl.source === 'Jastrow' ? cl.evidence : undefined;
    const detail = (cl: Claim[]) => {
      const f = cl.find((x) => x.source === 'Frank');
      return f && frankEntry ? `Frank p. ${frankEntry.page}` : undefined;
    };
    const passage = (ref?: string | null) => {
      const c = ref ? info[n].contexts.find((x) => x.ref === ref) : undefined;
      return c ? { ref: c.ref, he: c.he, hlStart: c.hlStart, hlEnd: c.hlEnd, enHtml: c.enHtml } : {};
    };
    const agree = [...new Set((r.agree ?? []).filter(ok).map((c) => c.source))];
    const same: Proposal[] = (r.same ?? [])
      .map((p) => ({ p, src: (p.sources ?? []).filter(ok).filter((c) => !agree.includes(c.source)) }))
      .filter(({ p, src }) => p.text && src.length)
      .map(({ p, src }) => ({
        text: p.text.trim(),
        sources: [...new Set(src.map((c) => c.source))],
        ref: c0.ref, he: c0.he, hlStart: c0.hlStart, hlEnd: c0.hlEnd, enHtml: c0.enHtml,
        ...(srcText(src.find((c) => PASSAGE.includes(c.source)) ?? src[0]) ? { srcText: srcText(src.find((c) => PASSAGE.includes(c.source)) ?? src[0]) } : {}),
        ...(detail(src) ? { detail: detail(src) } : {}),
      }));
    const other: Proposal[] = (r.other ?? [])
      .map((p) => ({ p, src: (p.sources ?? []).filter(ok) }))
      .filter(({ p, src }) => p.text && src.length)
      .map(({ p, src }) => ({
        text: p.text.trim(),
        sources: [...new Set(src.map((c) => c.source))],
        ...passage(p.ref),
        ...(!p.ref || !info[n].contexts.some((x) => x.ref === p.ref) ? { detail: detail(src) ?? 'general sense' } : {}),
        ...(srcText(src[0]) ? { srcText: srcText(src[0]) } : {}),
      }));
    out[n] = { agree, same, other, checked };
    report.words++;
    if (same.length || other.length) report.differ++;
    else report.agreeAll++;
  }
  const cost = stepCost();
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const prev = fs.existsSync(OUT) ? (JSON.parse(fs.readFileSync(OUT, 'utf8')) as { words: Record<string, LexSources> }).words : {};
  fs.writeFileSync(
    OUT,
    JSON.stringify({ updated: new Date().toISOString(), report, steps, cost, costTotal: Object.values(cost).reduce((a, b) => a + b, 0), words: { ...prev, ...out } }, null, 1),
  );
  log(`${report.words} words compared: ${report.agreeAll} all sources agree, ${report.differ} with other meanings; ${report.rejected.length} claims rejected (quote not in the source); no answer: ${report.noAnswer.length}`);
  log('cost', cost);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
