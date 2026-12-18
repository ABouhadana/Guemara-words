// Lexique 500: what each source says about every word, compared with the Lexique's English → lexicon-sources.json,
// read by the verification screen. Rules agreed with the owner on 2026-12-10 (private doc "source-review").
//
// 1. Meanings: up to 30 places of the word (results/lexicon-candidates.json, from scripts/lexicon.ts) are sorted by
//    meaning (CLAUDE_MODEL, the aligner's English word as a hint). The card keeps its main place; one place is added
//    for every other real meaning (max 6), with how often each meaning occurs → results/lexicon-contexts.json.
// 2. Sources at each place: Sefaria (bold = literal, plain = context) · Steinsaltz HE (bold Aramaic → [Hebrew]
//    pairs kept) · ArtScroll (owner's recordings; the amud plus the end/start of its neighbours, the occurrence's
//    number on the amud, quotes checked ≥ 90%) · Jastrow (all entries, uncut, "v. X" references followed; which entry
//    is this word is decided BLIND to the Lexique by two models; "cites this page" when its sense cites the amud) ·
//    Frank (results/lexicon-frank.json: linked entries and senses that two reads agree on).
// 3. Comparison with the Lexique (JUDGE1_MODEL): agree / another meaning here / another meaning elsewhere; each
//    claim must quote its source; code checks the quotes and labels literal vs context.
// 4. Aligner (no AI): Sefaria ✓✓ when it confirms our reading of Steinsaltz (Wilson ≥ 60%, own words, free checks
//    pass); if it disagrees, Sefaria does not count and the word goes to the owner with the evidence.
// 5. Families: Steinsaltz (Sefaria + Steinsaltz HE), ArtScroll, Frank, Jastrow. "One family only" and a split
//    between Sefaria and Steinsaltz HE are shown as warnings; the Lexique's text is never changed.
//
// Env: ANTHROPIC_API_KEY, PRIVATE_DIR, CLAUDE_MODEL, JUDGE1_MODEL, LEX_WORDS (e.g. "1-25").
// WORDLIST=additions (scripts/wordlist.ts): the proposed additions, same rules; inputs and outputs in
//   PRIVATE_DIR/results/additions (their lexicon-info.json and candidates from scripts/lexicon.ts, their Frank links from
//   scripts/frank_lexicon.py); words are done 30 at a time and the run stops cleanly between two groups once CAP_USD
//   (default $130) is reached. DRY_RUN=1: no API call, prints the planned calls and an estimated cost.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import LEX from '../src/data/lexique-500.json';
import INFO from '../public/data/lexicon.json';
import { noYV, normWord, stripHtml, yvAllowed, yvLooseSource, yvVariants } from '../src/lib/hebrew';
import { boldRuns, markOccurrence, richText, shortPhrase } from '../src/lib/shared';
import type { LexContext, LexSources, Proposal, SourceName } from '../src/lib/lexicon';
import { buildAligner } from './aligner';
import type { Occurrences, OccSeg } from './corpus';
import { artscroll, cacheGet, cachePut, countStep, PRIVATE, stepCost, steps } from './v4';
import { additionWords, ADDITIONS, CAP_USD, DRY_RUN, overCap, perCall, readJSON, resultsDir, saveSpend, selectRange, spentEarlier } from './wordlist';

const KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const STRONG = process.env.JUDGE1_MODEL || 'claude-opus-5-5';
const ONLY = (process.env.LEX_WORDS || '').trim();
// RECHECK=1: only the words that no source confirmed in the last results; their main sentence is replaced by one
// where the word has the Lexique's meaning (chosen among the sorted places), then every source checks it again
const RECHECK = process.env.RECHECK === '1';
const RES = resultsDir(PRIVATE); // PRIVATE_DIR/results (Core) or PRIVATE_DIR/results/additions
const OUT = path.join(RES, 'lexicon-sources.json');
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// n: Core number, or "add:w001" for an addition; search: the form looked for in the texts (an addition's Bavli form)
type Word = { n: number | string; he: string; en: string; fr: string; search?: string };
type N = Word['n'];
const termOf = (w: Word) => (w.search ?? w.he).replace(/[?!]/g, '');
type Ctx = LexContext & { share?: number; meaning?: string };

// ---------- Claude and Sefaria, cached in the private repo ----------
let active = 0;
const waiting: (() => void)[] = [];
async function ask(prompt: string, maxTokens: number, step: string, model: string): Promise<string> {
  const k = `${model}|${maxTokens}|${prompt}`;
  const hit = cacheGet<{ text: string }>('claude', k);
  if (hit) return countStep(step, model, true), hit.text;
  if (DRY_RUN) throw new Error('DRY_RUN: no API call');
  if (active >= 5) await new Promise<void>((r) => waiting.push(r));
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
async function sefaria<T>(url: string): Promise<T | null> {
  const hit = cacheGet<T>('sefaria', url);
  if (hit !== undefined) return hit;
  // Sefaria refused some lookups in run 1 (too fast): one request every 1.2 s, patient retries
  for (let attempt = 1; attempt <= 6; attempt++) {
    const w = last + 1200 - Date.now();
    if (w > 0) await sleep(w);
    last = Date.now();
    try {
      const res = await fetch('https://www.sefaria.org' + url, { signal: AbortSignal.timeout(30_000) });
      if (res.ok) {
        const d = (await res.json()) as T;
        cachePut('sefaria', url, d);
        return d;
      }
      if (res.status === 404) return null;
    } catch {
      /* retry */
    }
    await sleep(5000 * attempt);
  }
  log(`Sefaria: no answer for ${url.slice(0, 90)}`);
  return null;
}
const jsonArr = <T,>(t: string): T[] => {
  const m = t.match(/\[[\s\S]*\]/);
  try {
    return m ? (JSON.parse(m[0]) as T[]) : [];
  } catch {
    return [];
  }
};

// ---------- text helpers ----------
const vowelForm = (s: string) => s.normalize('NFC').replace(/[^ְ-ׇּׁׂא-ת ]/g, '').replace(/\s+/g, ' ').trim();
const flat = (s: string) =>
  stripHtml(s || '')
    .normalize('NFC')
    .replace(/[֑-ׇ]/g, '')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\p{L}\p{N}'"]+/gu, ' ')
    .toLowerCase()
    .trim();
// a quote is checked without quotation marks (the material can be JSON, where they are escaped)
const unq = (s: string) => flat(s).replace(/"/g, ' ').replace(/\s+/g, ' ').trim();
const quoted = (q: string, material: string) => unq(q).length >= 2 && unq(material).includes(unq(q));
/** ≥ 90% of the quote's words found in order in the OCR text (one OCR typo does not reject a right quote) */
function fuzzyIn(q: string, text: string): boolean {
  const a = flat(q).split(' ').filter(Boolean);
  const b = flat(text).split(' ');
  if (!a.length) return false;
  for (let i = 0; i < b.length; i++) {
    if (b[i] !== a[0] && b[i] !== a[1]) continue;
    let k = 0;
    for (let j = i; j < Math.min(b.length, i + a.length * 2) && k < a.length; j++) if (b[j] === a[k]) k++;
    if (k / a.length >= 0.9) return true;
  }
  return false;
}
const amudOf = (ref: string) => {
  const m = ref.match(/^(.*) (\d+)([ab])(?::\d+)?$/);
  return m ? { tractate: m[1], daf: `${m[2]}${m[3]}`, num: Number(m[2]), side: m[3] } : null;
};
const neighbour = (num: number, side: string, d: -1 | 1) => (d === 1 ? (side === 'a' ? `${num}b` : `${num + 1}a`) : side === 'b' ? `${num}a` : `${num - 1}b`);
const phrase = (c: Ctx) => {
  const p = shortPhrase(c.he, c.hlStart, c.hlEnd, 6, 18);
  return markOccurrence(c.he.slice(p.start, p.end), c.hlStart - p.start, c.hlEnd - p.start);
};
const boldText = (html: string) => {
  const ch = richText(html);
  return boldRuns(ch).map((r) => ch.slice(r.start, r.end).map((c) => c.c).join('')).join(' | ');
};
const clean = (t: string) => t.replace(/[^\S\n]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
const lettersOf = (s: string) => normWord(s).replace(/ /g, '');

// ---------- corpus (aligner, occurrence number on the amud) ----------
function loadCorpus(): { occ: Occurrences; byAmud: Map<string, OccSeg[]> } {
  const DIR = path.join(PRIVATE, 'corpus', 'bavli');
  const fl = (t: unknown): string[] => (typeof t === 'string' ? [t] : Array.isArray(t) ? t.flatMap(fl) : []);
  const read = (f: string) => JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString('utf8')) as { text: unknown[] };
  const occ: Occurrences = { tractates: [] };
  const byAmud = new Map<string, OccSeg[]>();
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.he.json.gz'))) {
    const t = f.slice(0, -11);
    const H = read(path.join(DIR, f)).text;
    const E = read(path.join(DIR, `${t}.en.json.gz`)).text;
    const segs: OccSeg[] = [];
    for (let a = 0; a < H.length; a++) {
      const hs = fl(H[a]);
      const es = fl(E[a]);
      if (!hs.length || hs.length !== es.length) continue;
      const amud = `${t} ${Math.floor(a / 2) + 1}${a % 2 ? 'b' : 'a'}`;
      const list: OccSeg[] = [];
      hs.forEach((h, k) => {
        const he = stripHtml(h);
        list.push({ ref: `${amud}:${k + 1}`, he, enHtml: es[k], norm: ` ${normWord(he)} ` });
      });
      segs.push(...list);
      byAmud.set(amud, list);
    }
    occ.tractates.push({ name: t, norm: '', segs });
  }
  return { occ, byAmud };
}

// ---------- 1. meanings ----------
type Group = { meaning: string; ids: number[] };
function meaningsPrompt(w: Word, cands: Ctx[]): string {
  const items = cands.map((c, i) => ({ id: i + 1, aramaic: phrase(c), english_bold: boldText(c.enHtml).slice(0, 300), aligner_hint: c.gloss ?? null }));
  const prompt = `Below are places in the Talmud where the expression ${w.he} appears (marked ⟦ ⟧), each with the literal (bold) part of the Koren-Steinsaltz English, and a statistical hint (the English word most linked to it there; often wrong for small words).
Group the places by the meaning the marked words have there (a distinct sense, not a wording variant; places where the marked letters are another word go in their own group "other word"). Give each group a short English meaning (max 6 words, the marked words only).
Reply only with JSON: [{"meaning": "...", "ids": [1, 4, 7]}]

${JSON.stringify(items, null, 1)}`;
  return prompt;
}
async function sortMeanings(w: Word, cands: Ctx[]): Promise<Group[]> {
  if (cands.length < 2) return [];
  const prompt = meaningsPrompt(w, cands);
  return jsonArr<Group>(await ask(prompt, cands.length > 30 ? 4000 : 1500, 'lex-meanings', MODEL)).filter((g) => g.meaning && Array.isArray(g.ids));
}

/** which group of places has the Lexique's meaning (the same sense, wording may differ); -1 if none */
async function lexiqueGroup(w: Word, groups: Group[]): Promise<number> {
  if (!groups.length) return -1;
  const prompt = `A Talmud vocabulary list gives the word ${w.he} the meaning "${w.en}". Below are groups of places where the word appears, each with the meaning it has there. Which group has the SAME sense as the list's meaning (wording may differ; one of the list's glosses is enough)? A group where the letters are another word (a name, a homograph) is never it.
Reply only with JSON: {"group": <number, or 0 if none>}

${groups.map((g, i) => `${i + 1}. ${g.meaning} (${g.ids.length} places)`).join('\n')}`;
  const m = (await ask(prompt, 200, 'lex-recheck-group', MODEL)).match(/"group"\s*:\s*(\d+)/);
  const k = m ? Number(m[1]) : 0;
  return k >= 1 && k <= groups.length ? k - 1 : -1;
}

// ---------- 2a. Steinsaltz HE: bold Aramaic → [Hebrew] pairs ----------
type Stz = { pair: { aramaic: string; hebrew: string | null } | null; explanation: string };
async function steinsaltzAt(c: Ctx, term: string): Promise<Stz | null> {
  const fl = (t: unknown): string[] => (typeof t === 'string' ? [t] : Array.isArray(t) ? t.flatMap(fl) : []);
  const d = await sefaria<{ versions?: { language?: string; text?: unknown }[] }>(`/api/v3/texts/${encodeURIComponent(`Steinsaltz on ${c.ref}`)}?version=hebrew`);
  const html = fl(d?.versions?.find((v) => v.language === 'he')?.text ?? d?.versions?.[0]?.text).join(' ');
  if (!html) return null;
  const pairs = [...html.matchAll(/<b>([\s\S]*?)<\/b>\s*(?:<small>\s*\[([\s\S]*?)\]\s*<\/small>)?/g)].map((m) => ({ aramaic: stripHtml(m[1]).trim(), hebrew: m[2] ? stripHtml(m[2]).trim() : null }));
  const want = lettersOf(term);
  const pair =
    pairs.find((p) => lettersOf(p.aramaic) === want) ??
    pairs.find((p) => lettersOf(p.aramaic).includes(want) && want.length >= 2) ??
    pairs.find((p) => want.includes(lettersOf(p.aramaic)) && lettersOf(p.aramaic).length >= 2) ??
    // owner rule 17 Dec: only if not found, every combination with/without yud and vav
    (noYV(want).length >= 3 ? pairs.find((p) => noYV(lettersOf(p.aramaic)) === noYV(want)) ?? pairs.find((p) => noYV(lettersOf(p.aramaic)).includes(noYV(want))) : undefined) ??
    null;
  return { pair, explanation: stripHtml(html).slice(0, 1500) };
}

// ---------- 2b. Jastrow: all entries, uncut, references followed; which entry is this word: blind, two models ----------
type JEntry = { headword: string; senses: { n: number; text: string; cites: string[] }[] };
function parseJastrow(e: { headword?: string; content?: unknown }): JEntry {
  const senses: JEntry['senses'] = [];
  const walk = (x: unknown) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') {
      const o = x as Record<string, unknown>;
      if (typeof o.definition === 'string') {
        const cites = [...o.definition.matchAll(/data-ref="([^"]+)"/g)].map((m) => m[1]).filter((r) => !r.startsWith('Jastrow'));
        senses.push({ n: senses.length + 1, text: stripHtml(o.definition).replace(/\s+/g, ' ').trim().slice(0, 600), cites });
      }
      for (const [k, v] of Object.entries(o)) if (k !== 'definition') walk(v);
    }
  };
  walk(e.content);
  return { headword: e.headword ?? '', senses };
}
async function jastrowEntries(term: string, ref: string): Promise<JEntry[]> {
  type Raw = { headword?: string; parent_lexicon?: string; content?: unknown };
  const words = [term, ...(term.includes(' ') ? term.split(' ') : [])];
  const raw: Raw[] = [];
  const look = async (t: string, keep: (e: Raw) => boolean = () => true) => {
    const list = await sefaria<Raw[]>(`/api/words/${encodeURIComponent(t.replace(/[?!.,:;]/g, ''))}?lookup_ref=${encodeURIComponent(ref)}`);
    for (const e of Array.isArray(list) ? list : []) if ((e.parent_lexicon ?? '').includes('Jastrow') && !raw.some((r) => r.headword === e.headword) && keep(e)) raw.push(e);
  };
  for (const t of words) await look(t);
  // owner rule 17 Dec: only if Jastrow has nothing for the exact spelling, try it with/without yud and vav. Sefaria's
  // lookup also removes prefixes, so an entry found this way is kept only if its headword has exactly our word's
  // letters apart from yud/vav (test 18 Dec: מִשּׁוּם -> שֵׁם, שָׁאנֵי -> אֵינִי without this check).
  const skel = (s: string) => noYV(normWord(s.replace(/[^\u0590-\u05FF ]/g, ''))).replace(/ /g, '');
  if (!raw.length)
    for (const t of words)
      if (yvAllowed(t)) for (const v of yvVariants(t)) await look(v, (e) => skel(e.headword ?? '') === skel(t));
  const out = raw.map(parseJastrow);
  // "v. X": the entry it points to (one level)
  for (const e of [...out]) {
    const only = e.senses.length <= 2 && e.senses.every((s) => /\bv\.\s/.test(s.text) && s.text.length < 160);
    if (!only) continue;
    const target = JSON.stringify(raw.find((r) => r.headword === e.headword)?.content ?? '').match(/data-ref=\\"Jastrow, ([^"\\]+?) ?\d*\\"/);
    if (!target) continue;
    const list = await sefaria<Raw[]>(`/api/words/${encodeURIComponent(target[1].replace(/ [IVX]+$/, ''))}`);
    for (const r of Array.isArray(list) ? list : [])
      if ((r.parent_lexicon ?? '').includes('Jastrow') && !out.some((o) => o.headword === r.headword)) out.push({ ...parseJastrow(r), headword: `${r.headword} (from ${e.headword})` });
  }
  return out.slice(0, 8);
}
type JPick = { entry: JEntry; sense: number; strong: boolean } | null;
async function jastrowPick(w: Word, cs: Ctx[], entries: JEntry[]): Promise<JPick> {
  if (!entries.length) return null;
  const sents = cs.slice(0, 3).map((c) => ({ ref: c.ref, aramaic: phrase(c), english: c.enHtml.replace(/<(?!\/?b>)[^>]+>/g, '').slice(0, 600) }));
  const cands = entries.map((e, i) => ({ id: i + 1, headword: e.headword, senses: e.senses.map((s) => ({ n: s.n, text: s.text.slice(0, 350) })) }));
  const prompt = `Which of these entries of Jastrow's dictionary is the word marked ⟦ ⟧ in the FIRST sentence (the English is the Koren-Steinsaltz translation, literal part in bold)? The other sentences show the same word elsewhere.
The spelling may differ a little (vowels, prefix, verb form); a homograph or a word that only looks alike is "different".
For each entry answer "same", "different" or "unclear"; for "same" give the number of the sense that fits the first sentence (0 if none fits it).
Reply only with JSON: [{"id": 1, "verdict": "same|different|unclear", "sense": 2}]

Word: ${w.he}
Sentences: ${JSON.stringify(sents)}
Entries: ${JSON.stringify(cands)}`;
  const [a, b] = await Promise.all([ask(prompt, 800, 'lex-jastrow-1', STRONG), ask(prompt, 800, 'lex-jastrow-2', MODEL)]);
  const A = new Map(jsonArr<{ id: number; verdict: string; sense?: number }>(a).map((x) => [x.id, x]));
  const B = new Map(jsonArr<{ id: number; verdict: string; sense?: number }>(b).map((x) => [x.id, x]));
  for (let i = 0; i < entries.length; i++) {
    const x = A.get(i + 1);
    const y = B.get(i + 1);
    if (x?.verdict === 'same' && y?.verdict === 'same') {
      const sense = x.sense && x.sense === y.sense ? x.sense : 0;
      const am = amudOf(cs[0].ref);
      const cites = sense ? entries[i].senses[sense - 1]?.cites ?? [] : [];
      const strong = !!am && cites.some((r) => amudOf(r)?.tractate === am.tractate && amudOf(r)?.daf === am.daf);
      return { entry: entries[i], sense, strong };
    }
  }
  return null;
}

// ArtScroll places found by eye when the automatic match missed them (results/artscroll-manual.json, written after
// scripts/artscroll-check.py listed them): { "N": { ref, meaning, quote, agrees, note? } }
// (Core numbers only: an addition "add:w…" never matches)
const MANUAL_ART: Record<string, { ref: string; meaning: string; quote: string }> = (() => {
  const f = path.join(PRIVATE, 'results', 'artscroll-manual.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
})();
function manualArt(n: N, ref: string): { meaning: string; quote: string } | null {
  const m = MANUAL_ART[String(n)];
  return m && m.ref === ref ? { meaning: m.meaning, quote: m.quote } : null;
}

// ---------- 2c. ArtScroll at every recorded place ----------
type ArtAnswer = { key: string; found: boolean; meaning?: string | null; quote?: string | null; literal?: boolean };
async function artscrollStep(items: { key: string; c: Ctx; term: string }[], byAmud: Map<string, OccSeg[]>): Promise<Map<string, ArtAnswer>> {
  const groups = new Map<string, typeof items>();
  for (const x of items) {
    const a = amudOf(x.c.ref);
    if (!a || !artscroll(a.tractate, a.daf)) continue;
    const k = `${a.tractate}|${a.daf}`;
    groups.set(k, [...(groups.get(k) ?? []), x]);
  }
  const out = new Map<string, ArtAnswer>();
  log(`ArtScroll: ${[...groups.values()].reduce((s, v) => s + v.length, 0)} places on ${groups.size} amudim`);
  await Promise.all(
    [...groups.entries()].map(async ([k, list]) => {
      const [tractate, daf] = k.split('|');
      const a = amudOf(`${tractate} ${daf}`)!;
      const art = artscroll(tractate, daf)!;
      const prev = artscroll(tractate, neighbour(a.num, a.side, -1));
      const next = artscroll(tractate, neighbour(a.num, a.side, 1));
      const segs = byAmud.get(`${tractate} ${daf}`) ?? [];
      const data = list.map(({ key, c, term }) => {
        // which occurrence of the word on the amud (1st, 2nd…), counted in Sefaria's text
        const t = ` ${normWord(term)} `;
        let nth = 0;
        for (const s of segs) {
          const before = s.ref === c.ref ? ` ${normWord(c.he.slice(0, c.hlEnd))} ` : s.norm;
          nth += before.split(t).length - 1;
          if (s.ref === c.ref) break;
        }
        // owner rule 17 Dec: only if the exact spelling is not found, count it with/without yud and vav
        if (!nth && yvAllowed(term)) {
          const re = new RegExp(` ${yvLooseSource(normWord(term))}(?= )`, 'g');
          for (const s of segs) {
            const before = s.ref === c.ref ? ` ${normWord(c.he.slice(0, c.hlEnd))} ` : s.norm;
            nth += (before.match(re) ?? []).length;
            if (s.ref === c.ref) break;
          }
        }
        return { key, segment: c.ref.split(':').pop(), occurrence_on_amud: Math.max(1, nth), aramaic_phrase: phrase(c) };
      });
      const prompt = `Below is the ArtScroll (Schottenstein) English of one amud of the Talmud (${tractate} ${daf}), read by OCR from a screen recording (read A, and read B as a second reading), with the end of the previous amud and the start of the next one (a passage can spill over). ArtScroll translates phrase by phrase: the literal translation in bold, its explanation in plain type (the OCR lost the bold; tell them apart by style: the literal rendering follows the Aramaic closely). The OCR garbles most Hebrew letters; read through the noise.

For each item find where ArtScroll translates the marked expression ⟦ ⟧ ("segment" is Sefaria's segment number; "occurrence_on_amud" says which occurrence of these words on the amud it is) and give:
- "found": false if you cannot find that place;
- "meaning": ArtScroll's rendering of the MARKED words only, at most 8 words;
- "quote": ArtScroll's words for them, copied from the OCR text as it is, at most 15 words;
- "literal": true if the quote is ArtScroll's literal translation, false if it is only its explanation.
Reply only with a JSON array: [{"key": "...", "found": true, "meaning": "...", "quote": "...", "literal": true}]

Items:
${JSON.stringify(data, null, 1)}

End of the previous amud:
${prev ? clean(prev.readA).slice(-5000) : '(not recorded)'}

ArtScroll ${daf}, read A:
${clean(art.readA)}

ArtScroll ${daf}, read B:
${clean(art.readB).slice(0, 30000)}

Start of the next amud:
${next ? clean(next.readA).slice(0, 5000) : '(not recorded)'}`;
      try {
        for (const r of jsonArr<ArtAnswer>(await ask(prompt, 4000, 'lex-artscroll', MODEL))) {
          if (!list.some((x) => x.key === r.key)) continue;
          const all = [art.readA, art.readB, prev?.readA ?? '', next?.readA ?? ''].join('\n');
          out.set(r.key, { ...r, found: !!r.found && !!r.quote && fuzzyIn(r.quote, all) });
        }
      } catch (e) {
        log(`ArtScroll ${k}: ${(e as Error).message}`);
      }
    }),
  );
  return out;
}

// ---------- 3. comparison ----------
type Claim = { source: SourceName; evidence: string };
type Answer = { n: N; agree: Claim[]; same: { text: string; sources: Claim[] }[]; other: { text: string; ref?: string | null; sources: Claim[] }[] };
function comparePrompt(items: unknown[]): string {
  return `You compare the meaning given by a Talmud vocabulary list (the "Lexique") with what independent sources say, for each word below. The word is marked ⟦ ⟧ in a main passage; other passages show its other meanings.
Sources:
- "Sefaria": the Koren-Steinsaltz English (literal translation in <b>bold</b>, explanation in plain text);
- "Steinsaltz HE": Steinsaltz's Hebrew: "pair" is the Aramaic word with its bracketed Hebrew translation, "explanation" his running Hebrew text;
- "ArtScroll": ArtScroll's rendering at that passage (from the owner's recordings), with its exact words;
- "Jastrow": the Jastrow entry and sense that two independent readers matched to this word here (null if none);
- "Frank": the entry of Frank's Practical Talmud Dictionary linked to this word, with its senses (null if none).
For each word, source by source:
1. "agree": the source gives the Lexique's meaning for the marked word at the MAIN passage (wording may differ; the Lexique may give several glosses). A dictionary agrees when its sense is the Lexique's meaning and fits the main passage.
2. "same": the source gives a DIFFERENT meaning for the marked word at the main passage (group sources giving the same different meaning).
3. "other": a distinct meaning in another passage given here ("ref" = that passage), or a distinct dictionary sense the word really has in the Bavli ("ref": null). Not wording variants of the Lexique's meaning, not senses of another word. At most 5.
"text": English, at most 8 words, the marked words only, keep negations and pronouns, no brackets; your own words for Frank and Jastrow; translate Steinsaltz's Hebrew into English.
Every claim needs "evidence": words copied EXACTLY from that source's material below (Steinsaltz HE: the Hebrew words; at most 15 words). Leave a source out if it has no material or says nothing about the word.
Reply only with a JSON array:
[{"n": 1, "agree": [{"source": "Sefaria", "evidence": "..."}], "same": [{"text": "...", "sources": [{"source": "ArtScroll", "evidence": "..."}]}], "other": [{"text": "...", "ref": "Shabbat 2a:3", "sources": [{"source": "Sefaria", "evidence": "..."}]}]}]

Words:
${JSON.stringify(items, null, 1)}`;
}

/** the free checks already used for the cards: לֵיהּ → "him"; no meaning ending on a dangling word */
const DANGLE = new Set(['to', 'of', 'the', 'a', 'an', 'you', "didn't", 'is', 'are', 'that', 'for', 'with', 'and', 'or', 'but', 'what']);
function freeChecksOk(he: string, meaning: string): boolean {
  const m = meaning.toLowerCase().replace(/’/g, "'").trim();
  if (normWord(he).includes('ליה') && !/\bhim\b/.test(m)) return false;
  const lastW = m.split(/\s+/).pop()?.replace(/[?.!,]/g, '') ?? '';
  return !DANGLE.has(lastW);
}
const FAMILY: Record<SourceName, string> = { Sefaria: 'Steinsaltz', 'Steinsaltz HE': 'Steinsaltz', ArtScroll: 'ArtScroll', Frank: 'Frank', Jastrow: 'Jastrow', Aligner: 'Steinsaltz' };

// ---------- main ----------
type Info = Record<string, { count: number; vowels: string; sefariaForm?: string; gemaraForm?: string; contexts: Ctx[] }>;
type FW = { status: string; entries: { page: number; head: string; kind: string; sense: number | null; senses: { n: number; en: string; he?: string | null }[]; grammar?: string | null }[]; near: { page: number; head: string; kind: string; why: string }[] };
type Data = { info: Info; cands: Record<string, Ctx[]>; frank: Record<string, FW>; noLexSense: Set<N>; byAmud: Map<string, OccSeg[]>; al: ReturnType<typeof buildAligner> };
const spentNow = () => Object.values(stepCost()).reduce((a, b) => a + b, 0);
async function main() {
  if (!KEY && !DRY_RUN) throw new Error('ANTHROPIC_API_KEY missing');
  // the additions' "lexicon.json" (main passage, count) is their private lexicon-info.json, made by scripts/lexicon.ts
  const info: Info = ADDITIONS
    ? readJSON<{ words: Info }>(path.join(RES, 'lexicon-info.json'), { words: {} }).words
    : (INFO as unknown as { words: Info }).words;
  const candFile = path.join(RES, 'lexicon-candidates.json');
  const cands: Record<string, Ctx[]> = fs.existsSync(candFile) ? JSON.parse(fs.readFileSync(candFile, 'utf8')) : {};
  const frankFile = path.join(RES, 'lexicon-frank.json');
  const frank: Record<string, FW> = fs.existsSync(frankFile) ? JSON.parse(fs.readFileSync(frankFile, 'utf8')).words : {};
  let words: Word[] = ADDITIONS
    ? additionWords(PRIVATE)
    : // Core: a card that shows the Gemara's form (gemaraForm, owner 17 Dec 2026) is compared under that form
      (LEX as { words: Word[] }).words.map((w) => (info[w.n]?.gemaraForm ? { ...w, search: info[w.n].gemaraForm } : w));
  if (ADDITIONS && !Object.keys(info).length) throw new Error(`${path.join(RES, 'lexicon-info.json')} missing: run WORDLIST=additions scripts/lexicon.ts first`);
  if (ONLY) words = selectRange(words, ONLY);
  const prevAll = fs.existsSync(OUT) ? (JSON.parse(fs.readFileSync(OUT, 'utf8')) as { words: Record<string, LexSources> }).words : {};
  if (RECHECK) words = words.filter((w) => prevAll[w.n] && !prevAll[w.n].agree.length);
  const noLexSense = new Set<N>();
  log(`${words.length} ${ADDITIONS ? 'additions' : 'words'}${RECHECK ? ' (recheck: no source confirmed them)' : ''}`);
  if (DRY_RUN) return dryRun(words, info, cands, frank);
  const { occ, byAmud } = loadCorpus();
  const al = buildAligner(occ, log);
  const data: Data = { info, cands, frank, noLexSense, byAmud, al };
  if (!ADDITIONS) return runWords(words, data); // the Core: all the words at once, as before
  // additions: 30 words at a time (a multiple of 3, the size of a comparison batch); the cap is checked between groups,
  // so a group is never left half done; each group's results are merged into the files at once
  for (let k = 0; k < words.length; k += 30) {
    if (overCap(spentNow())) {
      log(`cap of $${CAP_USD} reached ($${(spentEarlier + spentNow()).toFixed(2)} spent in this run): stopped before ${words[k].n}; ${k} of ${words.length} additions done and saved. Run again to continue (answers already paid come from the cache).`);
      break;
    }
    log(`additions ${k + 1}-${Math.min(words.length, k + 30)} of ${words.length}`);
    await runWords(words.slice(k, k + 30), data);
    saveSpend(spentNow());
  }
}

// ---------- DRY_RUN: what a run would do and what it would cost (no API call; the cache is only looked at) ----------
// Prices per call come from the last run report of this script on the Core (PRIVATE_DIR/results/lexicon-sources.json:
// calls and tokens per step); the owner's figure for the Core (≈$40–50 for 500 words) is printed as a cross-check.
function dryRun(words: Word[], info: Info, cands: Record<string, Ctx[]>, frank: Record<string, FW>) {
  type StepRec = { calls: number; cached: number; input: number; output: number; model: Record<string, number> };
  const core = readJSON<{ steps?: Record<string, StepRec>; updated?: string }>(path.join(PRIVATE, 'results', 'lexicon-sources.json'), {});
  const price = (step: string, fallback: number) => perCall(core.steps, step) ?? fallback;
  const rec = (ref: string) => {
    const a = amudOf(ref);
    return a && artscroll(a.tractate, a.daf) ? `${a.tractate}|${a.daf}` : null;
  };
  const size = ADDITIONS ? 30 : words.length || 1;
  let withPassage = 0, meanNew = 0, meanCached = 0, artMin = 0, artMax = 0, compares = 0, frankLinked = 0, frankMissing = 0;
  for (let k = 0; k < words.length; k += size) {
    const chunk = words.slice(k, k + size);
    const amMin = new Set<string>(), amMax = new Set<string>();
    let n = 0;
    for (const w of chunk) {
      const inf = info[w.n];
      const main = inf?.contexts?.[0];
      const cs = cands[w.n] ?? [];
      if (!frank[w.n]) frankMissing++;
      else if (frank[w.n].status === 'linked') frankLinked++;
      log(`${ADDITIONS ? String(w.n).replace('add:', '') : `N° ${w.n}`} ${w.he}${w.search && w.search !== w.he ? ` (Bavli ${w.search})` : ''}: ${inf?.count ?? 0} places${main ? `, card passage ${main.ref}` : ', NO Gemara passage'}, ${cs.length} sampled places${frank[w.n] ? `, Frank ${frank[w.n].status}` : ''}`);
      if (!main) continue;
      n++;
      if (cs.length >= 2) (cacheGet('claude', `${MODEL}|${cs.length > 30 ? 4000 : 1500}|${meaningsPrompt(w, cs)}`) ? meanCached++ : meanNew++);
      const r0 = rec(main.ref);
      if (r0) amMin.add(r0);
      for (const c of [...inf.contexts, ...cs]) {
        const r = rec(c.ref);
        if (r) amMax.add(r);
      }
    }
    withPassage += n;
    artMin += amMin.size;
    artMax += amMax.size;
    compares += Math.ceil(n / 3);
  }
  const pM = price('lex-meanings', 0.056), pA = price('lex-artscroll', 0.069), pJ = price('lex-jastrow-1', 0.041) + price('lex-jastrow-2', 0.009), pC = price('lex-compare', 0.32);
  const lo = meanNew * pM + artMin * pA + compares * pC;
  const hi = meanNew * pM + artMax * pA + withPassage * pJ + compares * pC;
  const owner = (45 * words.length) / 500;
  log(`DRY RUN (${ADDITIONS ? 'additions' : 'Core'}) — lexicon stage, no API call`);
  log(`  words: ${words.length} · with a Gemara passage: ${withPassage} · without: ${words.length - withPassage}`);
  log(`  Frank (results of frank_lexicon.py): ${frankLinked} linked, ${Object.keys(frank).length ? `${frankMissing} not in the file` : 'file not made yet (frank_lexicon.py runs first in the workflow)'}`);
  log(`  meaning sorts: ${meanNew} to ask, ${meanCached} already in the cache · $${pM.toFixed(3)} each`);
  log(`  ArtScroll reads: ${artMin}–${artMax} amudim · $${pA.toFixed(3)} each`);
  log(`  Jastrow (two blind reads): up to ${withPassage} words · $${pJ.toFixed(3)} per word`);
  log(`  comparisons (3 words per call, strong model): ${compares} · $${pC.toFixed(3)} each`);
  log(`  Sefaria lookups (free, 1.2 s each): about ${withPassage * 6}–${withPassage * 9} → ${Math.round((withPassage * 6 * 1.2) / 60)}–${Math.round((withPassage * 9 * 1.2) / 60)} min`);
  log(`  ESTIMATED COST lexicon-sources: $${lo.toFixed(0)}–${hi.toFixed(0)} (prices per call from the Core run of ${core.updated?.slice(0, 10) ?? '?'}); owner's Core figure scaled: ≈$${owner.toFixed(0)}`);
  log(`  + frank_lexicon.py (see its own dry run); cap: $${CAP_USD} for the whole run${spentEarlier ? ` ($${spentEarlier.toFixed(2)} already spent in it)` : ''}`);
}

async function runWords(words: Word[], { info, cands, frank, noLexSense, byAmud, al }: Data) {
  // 1. meanings → contexts (the main place stays first)
  const contexts = new Map<N, Ctx[]>();
  await Promise.all(
    words.map(async (w) => {
      const main = info[w.n]?.contexts?.[0];
      if (!main) return contexts.set(w.n, []);
      const cs = cands[w.n] ?? [];
      const groups = await sortMeanings(w, cs).catch(() => [] as Group[]);
      const total = groups.reduce((s, g) => s + g.ids.length, 0) || 1;
      let mainGroup = groups.find((g) => g.ids.some((i) => cs[i - 1]?.ref === main.ref));
      let first: Ctx = main;
      if (RECHECK) {
        // a sentence where the word has the Lexique's meaning (a page recorded in ArtScroll first)
        const gi = await lexiqueGroup(w, groups).catch(() => -1);
        if (gi < 0) noLexSense.add(w.n);
        else if (groups[gi] !== mainGroup) {
          const ids = groups[gi].ids.filter((i) => cs[i - 1]);
          const rec = ids.find((i) => { const a = amudOf(cs[i - 1].ref); return !!a && !!artscroll(a.tractate, a.daf); });
          const pick = cs[(rec ?? ids[0]) - 1];
          if (pick) {
            first = pick;
            mainGroup = groups[gi];
          }
        }
      }
      const list: Ctx[] = [{ ...first, ...(mainGroup ? { share: mainGroup.ids.length / total, meaning: mainGroup.meaning } : {}) }];
      if (first !== main) list.push(main);
      for (const g of [...groups].sort((a, b) => b.ids.length - a.ids.length)) {
        if (list.length >= 6 || g === mainGroup || /other word/i.test(g.meaning) || g.ids.length < Math.max(2, 0.05 * total)) continue;
        const c = cs[g.ids[0] - 1];
        if (c && !list.some((x) => x.ref === c.ref)) list.push({ ...c, share: g.ids.length / total, meaning: g.meaning });
      }
      for (const c of info[w.n].contexts.slice(1)) if (list.length < 3 && !list.some((x) => x.ref === c.ref)) list.push(c);
      contexts.set(w.n, list);
    }),
  );
  log('meanings sorted');

  // 2. sources
  const art = await artscrollStep(
    words.flatMap((w) => (contexts.get(w.n) ?? []).map((c, i) => ({ key: `${w.n}:${i}`, c, term: termOf(w) }))),
    byAmud,
  );
  const stz = new Map<string, Stz | null>();
  const jas = new Map<N, JPick>();
  await Promise.all(
    words.map(async (w) => {
      const cs = contexts.get(w.n) ?? [];
      const term = termOf(w).trim();
      for (let i = 0; i < cs.length; i++) stz.set(`${w.n}:${i}`, await steinsaltzAt(cs[i], term).catch(() => null));
      if (cs.length) jas.set(w.n, await jastrowPick(w, cs, await jastrowEntries(term, cs[0].ref).catch(() => [])).catch(() => null));
    }),
  );
  log('Steinsaltz and Jastrow fetched');

  const material = new Map<N, Record<string, unknown>>();
  const raw = new Map<N, Record<string, string>>();
  for (const w of words) {
    const cs = contexts.get(w.n) ?? [];
    if (!cs.length) continue;
    const at = (i: number) => {
      const s = stz.get(`${w.n}:${i}`);
      const a = art.get(`${w.n}:${i}`);
      return {
        ref: cs[i].ref,
        aramaic: phrase(cs[i]),
        sefaria_english: cs[i].enHtml.replace(/<(?!\/?b>)[^>]+>/g, '').slice(0, 1200),
        steinsaltz_hebrew: s ? { pair: s.pair, explanation: s.explanation.slice(0, 700) } : null,
        artscroll: a?.found ? { meaning: a.meaning, quote: a.quote } : manualArt(w.n, cs[i].ref),
        ...(cs[i].meaning ? { how_often: `${Math.round((cs[i].share ?? 0) * 100)}% of places` } : {}),
      };
    };
    const j = jas.get(w.n);
    const f = frank[w.n];
    const fr = f?.status === 'linked' ? f.entries.map((e) => ({ page: e.page, headword: e.head, link: e.kind, grammar: e.grammar ?? null, senses: e.senses, sense_matched: e.sense })) : null;
    material.set(w.n, {
      n: w.n,
      word: w.he,
      lexique_meaning: w.en,
      main_passage: at(0),
      jastrow: j ? { headword: j.entry.headword, senses: j.entry.senses.map((s) => ({ n: s.n, text: s.text.slice(0, 350) })), sense_matched: j.sense } : null,
      frank: fr,
      other_passages: cs.slice(1).map((_, i) => at(i + 1)),
    });
    raw.set(w.n, {
      Sefaria: cs.map((c) => c.enHtml).join(' | '),
      'Steinsaltz HE': cs.map((_, i) => { const s = stz.get(`${w.n}:${i}`); return s ? `${s.pair?.aramaic ?? ''} ${s.pair?.hebrew ?? ''} ${s.explanation}` : ''; }).join(' | '),
      ArtScroll: cs.map((_, i) => { const a = art.get(`${w.n}:${i}`); const m = a?.found ? null : manualArt(w.n, cs[i].ref); return a?.found ? `${a.quote} ${a.meaning}` : m ? `${m.quote} ${m.meaning}` : ''; }).join(' | '), // a place found by eye (artscroll-manual.json) is checkable evidence too
      Jastrow: j ? JSON.stringify(j.entry) : '',
      Frank: fr ? JSON.stringify(fr) : '',
    });
  }
  fs.mkdirSync(RES, { recursive: true });
  // kept for every word (a recheck of a few words must not erase the others' materials)
  const matFile = path.join(RES, 'lexicon-materials.json');
  const prevMat = fs.existsSync(matFile) ? JSON.parse(fs.readFileSync(matFile, 'utf8')) : {};
  fs.writeFileSync(matFile, JSON.stringify({ ...prevMat, ...Object.fromEntries(material) }, null, 1));
  const ctxFile = path.join(RES, 'lexicon-contexts.json');
  const prevCtx = fs.existsSync(ctxFile) ? JSON.parse(fs.readFileSync(ctxFile, 'utf8')) : {};
  fs.writeFileSync(ctxFile, JSON.stringify({ ...prevCtx, ...Object.fromEntries(contexts) }));

  const ids = [...material.keys()];
  const answers = new Map<N, Answer>();
  const batches: N[][] = [];
  for (let k = 0; k < ids.length; k += 3) batches.push(ids.slice(k, k + 3));
  let done = 0;
  await Promise.all(
    batches.map(async (b) => {
      try {
        for (const r of jsonArr<Answer>(await ask(comparePrompt(b.map((n) => material.get(n))), 7000, 'lex-compare', STRONG))) if (b.includes(r.n)) answers.set(r.n, r);
      } catch (e) {
        log(`compare ${b.join(',')}: ${(e as Error).message}`);
      }
      if (++done % 20 === 0) log(`compared ${done}/${batches.length} batches`);
    }),
  );

  // 4–5. checks, labels, families, warnings
  const out: Record<string, LexSources> = {};
  const report = { words: 0, agreeAll: 0, oneFamily: 0, differ: 0, split: 0, alignerConfirmed: 0, alignerDisagree: 0, noAnswer: [] as N[], rejected: [] as { n: N; source: string; evidence: string }[] };
  for (const n of ids) {
    const w = words.find((x) => x.n === n)!;
    const cs = contexts.get(n)!;
    const c0 = cs[0];
    const r = answers.get(n);
    const mat = raw.get(n)!;
    // a source counts as checked only if it had real material (the ' | ' between empty places is not material)
    const checked = (Object.keys(mat) as SourceName[]).filter((s) => (mat[s] ?? '').replace(/[\s|]/g, ''));
    if (!r) {
      report.noAnswer.push(n);
      continue;
    }
    const ok = (c: Claim) => {
      const good = !!c && checked.includes(c.source) && !!c.evidence && (c.source === 'ArtScroll' ? fuzzyIn(c.evidence, mat.ArtScroll) || quoted(c.evidence, mat.ArtScroll) : quoted(c.evidence, mat[c.source]));
      if (c && !good) report.rejected.push({ n, source: c.source, evidence: c.evidence });
      return good;
    };
    const warnings: string[] = [];
    const badges: string[] = [];
    let agreeClaims = (r.agree ?? []).filter(ok);
    // labels: literal or context
    const label = (c: Claim, i = 0): string => {
      if (c.source === 'Sefaria') return quoted(c.evidence, boldText(cs[i]?.enHtml ?? '')) ? 'Sefaria' : 'Sefaria · context';
      if (c.source === 'Steinsaltz HE') {
        const p = stz.get(`${n}:${i}`)?.pair;
        return p && quoted(c.evidence, `${p.aramaic} ${p.hebrew ?? ''}`) ? 'Steinsaltz HE' : 'Steinsaltz HE · context';
      }
      if (c.source === 'ArtScroll') return art.get(`${n}:${i}`)?.literal === false ? 'ArtScroll · context' : 'ArtScroll';
      if (c.source === 'Jastrow') return jas.get(n)?.strong ? 'Jastrow · cites this page' : 'Jastrow';
      return c.source;
    };
    // aligner: our reading of Sefaria's meaning, checked by counting
    const sef = agreeClaims.find((c) => c.source === 'Sefaria');
    if (sef) {
      // the meaning we read in Sefaria is the Lexique's (Sefaria agrees with it); the quote may run over neighbouring words
      const conf = al.confirm(c0.he, c0.hlStart, c0.hlEnd, c0.enHtml, w.en.replace(/[?!]/g, ''), null);
      if (conf.status === 'confirmed' && freeChecksOk(c0.he.slice(c0.hlStart, c0.hlEnd), w.en)) {
        report.alignerConfirmed++;
        badges.push(label(sef) + ' ✓✓');
      } else if (conf.status === 'disagree') {
        report.alignerDisagree++;
        agreeClaims = agreeClaims.filter((c) => c !== sef);
        warnings.push(`Aligner disagrees with our reading of Sefaria: ${conf.reasons.join('; ')}`);
      } else badges.push(label(sef));
    }
    for (const c of agreeClaims) if (c.source !== 'Sefaria') badges.push(label(c));
    const agree = [...new Set(agreeClaims.map((c) => c.source))];
    const srcText = (cl: Claim, i: number) => (cl.source === 'ArtScroll' ? art.get(`${n}:${i}`)?.quote ?? undefined : cl.source === 'Steinsaltz HE' || cl.source === 'Jastrow' ? cl.evidence : undefined);
    const fEntry = frank[n]?.entries?.[0];
    const passage = (ref?: string | null) => {
      const i = ref ? cs.findIndex((x) => x.ref === ref) : -1;
      return { i, p: i >= 0 ? { ref: cs[i].ref, he: cs[i].he, hlStart: cs[i].hlStart, hlEnd: cs[i].hlEnd, enHtml: cs[i].enHtml } : {} };
    };
    const same: Proposal[] = (r.same ?? [])
      .map((p) => ({ p, src: (p.sources ?? []).filter(ok).filter((c) => !agree.includes(c.source)) }))
      .filter(({ p, src }) => p.text && src.length)
      .map(({ p, src }) => {
        const lead = src.find((c) => ['ArtScroll', 'Steinsaltz HE', 'Sefaria'].includes(c.source)) ?? src[0];
        return {
          text: p.text.trim(),
          sources: [...new Set(src.map((c) => c.source))],
          badges: src.map((c) => label(c)),
          ref: c0.ref, he: c0.he, hlStart: c0.hlStart, hlEnd: c0.hlEnd, enHtml: c0.enHtml,
          ...(srcText(lead, 0) ? { srcText: srcText(lead, 0) } : {}),
          ...(src.some((c) => c.source === 'Frank') && fEntry ? { detail: `Frank p. ${fEntry.page}` } : {}),
        };
      });
    const other: Proposal[] = (r.other ?? [])
      .map((p) => ({ p, src: (p.sources ?? []).filter(ok) }))
      .filter(({ p, src }) => p.text && src.length)
      .map(({ p, src }) => {
        const { i, p: ps } = passage(p.ref);
        return {
          text: p.text.trim(),
          sources: [...new Set(src.map((c) => c.source))],
          badges: src.map((c) => label(c, Math.max(0, i))),
          ...ps,
          ...(i >= 0 && cs[i].share != null ? { share: Math.round((cs[i].share ?? 0) * 100) / 100 } : {}),
          ...(i < 0 ? { detail: src.some((c) => c.source === 'Frank') && fEntry ? `Frank p. ${fEntry.page}` : 'general sense' } : {}),
          ...(srcText(src[0], Math.max(0, i)) ? { srcText: srcText(src[0], Math.max(0, i)) } : {}),
        };
      });
    // families; Sefaria and Steinsaltz HE split
    const famAgree = new Set(agree.map((s) => FAMILY[s]));
    const stzOther = same.some((p) => p.sources.includes('Sefaria') || p.sources.includes('Steinsaltz HE'));
    if (famAgree.has('Steinsaltz') && stzOther) {
      famAgree.delete('Steinsaltz');
      report.split++;
      warnings.push('Sefaria and Steinsaltz HE disagree here (same author, different renderings): see both below.');
    }
    const oneFamily = famAgree.size === 1 && famAgree.has('Steinsaltz');
    if (oneFamily) warnings.push('Only the Steinsaltz family (Sefaria, Steinsaltz HE) confirms this meaning.');
    // spelling warnings (the Lexique is never changed)
    const inf = info[n];
    if (inf?.vowels === 'differs' && inf.sefariaForm) warnings.push(`Lexique: ${w.he.replace(/[?!]/g, '')} · Sefaria usually: ${inf.sefariaForm}`);
    for (const e of frank[n]?.entries ?? []) if (e.kind !== 'exact' && e.kind !== 'form' && vowelForm(e.head) !== vowelForm(w.he)) warnings.push(`Frank lists it as ${e.head} (p. ${e.page}), linked by meaning (${e.kind}).`);
    // a different word only matters when it looks like this one (same letters, other vowels): not every longer
    // expression that contains it
    for (const e of frank[n]?.near ?? [])
      if (e.why.includes('two models') && e.kind !== 'inside' && lettersOf(e.head) === lettersOf(w.he)) warnings.push(`Frank has a different word ${e.head} (p. ${e.page}).`);
    if (!inf?.count) warnings.push('No Gemara passage: commentary or yeshiva term.');
    if (noLexSense.has(n)) warnings.push("No sentence with the Lexique's meaning was found among the 30 places sampled (they may be mostly look-alike words): check the sentence before judging the Lexique.");
    out[n] = {
      agree,
      badges,
      families: famAgree.size,
      oneFamily,
      ...(c0.share != null ? { share: Math.round(c0.share * 100) / 100 } : {}),
      same,
      other,
      checked,
      ...(warnings.length ? { warnings } : {}),
    };
    report.words++;
    if (same.length || other.length) report.differ++;
    else if (oneFamily) report.oneFamily++;
    else report.agreeAll++;
  }
  const cost = stepCost();
  const prev = fs.existsSync(OUT) ? (JSON.parse(fs.readFileSync(OUT, 'utf8')) as { words: Record<string, LexSources> }).words : {};
  fs.writeFileSync(OUT, JSON.stringify({ updated: new Date().toISOString(), report, steps, cost, costTotal: Object.values(cost).reduce((a, b) => a + b, 0), words: { ...prev, ...out } }, null, 1));
  log(`${report.words} words: ${report.agreeAll} all agree (2+ families), ${report.oneFamily} one family only, ${report.differ} with other meanings, ${report.split} Sefaria/Steinsaltz split; aligner ✓✓ ${report.alignerConfirmed}, disagrees ${report.alignerDisagree}; ${report.rejected.length} claims rejected; no answer ${report.noAnswer.length}`);
  log('cost', cost);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
