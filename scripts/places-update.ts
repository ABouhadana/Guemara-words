// "All places" kept up to date for Core words (owner, 2026-12-16), with the Batch API (half price; results within 24 h).
// Same reading as places-all.ts (40 places per call, the marked words in a short Aramaic phrase + the bold of the
// Koren-Steinsaltz English, one number per place), for two sets the 13 Dec run did not cover:
//   missing — the Core words with no sorted places at all: every place of the word (Lexique form + Gemara form);
//   new     — words with a meaning not in their 13 Dec sort (an alternate with a sentence, kept or proposed, not linked
//             to a sorted group; or a main meaning changed in review): EVERY place of the word is read again with the
//             full, current list of meanings (precision first: a place with the new meaning may have been put in the
//             main meaning or a neighbouring one in the 13 Dec sort, when the new meaning was not offered).
// Env: ANTHROPIC_API_KEY, PRIVATE_DIR, CLAUDE_MODEL, WORDSET (missing | new | both), SAMPLE (places per word, to
//      measure; 0 = all), CAP_USD (estimated before sending; nothing is sent above it), DRY (1 = count only, free).
// Output: PRIVATE_DIR/results/places-update/<n>.json (same shape as places-all) — or, with SAMPLE, _sample-*.json only.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import LEX from '../src/data/lexique-500.json';
import LEXICON from '../public/data/lexicon.json';
import SOURCES from '../public/data/lexicon-sources.json';
import EVIDENCE from '../public/data/lexicon-evidence.json';
import REVIEWS from '../public/data/lexicon-reviews.json';
import { findWord, normalize, normWord, stripHtml } from '../src/lib/hebrew';
import { boldRuns, markOccurrence, richText, shortPhrase } from '../src/lib/shared';
import type { OccSeg } from './corpus';
import { cacheGet, cachePut, PRIVATE } from './v4';
import { additionWords, ADDITIONS, inName, readJSON } from './wordlist';
// WORDLIST=additions (Handoff step 3, owner 17 Dec 2026): the 178 proposed Core additions (PRIVATE_DIR/additions/
//   candidates-178.tsv). Every place of each word (its Bavli form), sorted with the usage groups of its 30-place sample
//   (results/additions/lexicon-places/<id>.json) + its main meaning + its proposed alternates — the same kind of list as
//   the Core 13 Dec sort, so group-map.ts can then attach the groups to the card's meanings. Places inside a name
//   (wordlist.ts inName, e.g. רָמִי בַּר …) are not read. Nothing in public/data; output results/additions/places-update.
// MEANINGS = JSON {"35": ["…", "…"]}: for ONLY words, this meaning list replaces the old one (a group that mixed senses).

const KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const WORDSET = (process.env.WORDSET || 'both').trim();
const SAMPLE = Number(process.env.SAMPLE || 0);
const CAP = Number(process.env.CAP_USD || 5);
const DRY = process.env.DRY === '1';
// ONLY = "127,46,…": just these words, every place read again with the full current list of meanings (why: spelling).
// FORMS = JSON {"127": ["מוּתָּר"], …}: the spellings the Gemara uses, searched as well as the Lexique form (owner, 17 Dec:
//   11 Core words written with/without a vowel letter ו/י in the Lexique, so most of their places were never found).
const ONLY = new Set((process.env.ONLY || '').split(',').map((x) => x.trim()).filter(Boolean).map(Number));
const FORMS = (JSON.parse(process.env.FORMS || '{}') ?? {}) as Record<string, string[]>; // the workflow passes null when none
// MAIN_FIRST = "395": the Lexique / reviewed main meaning was not in the word's old list (built from its few places): put it first.
const MAIN_FIRST = new Set((process.env.MAIN_FIRST || '').split(',').map((x) => x.trim()).filter(Boolean).map(Number));
// PREFIX = "237": the entry is a prefix joined to the next word (מִדְּ, owner 17 Dec): every word that begins with it, vowels
//   included (מִדְּקָתָנֵי, וּמִדְּ…), is a place; the whole joined word is marked so the reader sees what follows.
const PREFIX = new Set((process.env.PREFIX || '').split(',').map((x) => x.trim()).filter(Boolean).map(Number));
const MARKS = /[\u0591-\u05C7]/g;
const ACCENTS = /[\u0591-\u05AF\u05BD\u05BF\u05C0\u05C3-\u05C6]/g;
/** the prefix's letters with their vowels in a stable order (accents and meteg left out) */
const prefixKey = (s: string) => {
  const out: string[] = [];
  for (const ch of s.normalize('NFC').replace(ACCENTS, '')) {
    if (/[\u05D0-\u05EA]/.test(ch)) out.push(ch);
    else if (out.length) out[out.length - 1] += ch;
  }
  return out.map((x) => x[0] + [...x.slice(1)].sort().join(''));
};
function prefixPlaces(prefix: string): Place[] {
  const want = prefixKey(prefix);
  const out: Place[] = [];
  for (const sg of segs) {
    for (const m of sg.he.matchAll(/[\u05D0-\u05EA\u0591-\u05C7]+/g)) {
      const k = prefixKey(m[0]);
      // optional ו / וּ before the prefix; the word must go on after it
      const at = k[0]?.[0] === 'ו' && k.length > want.length + 1 ? 1 : 0;
      if (k.length <= want.length + at) continue;
      if (!want.every((x, i) => k[at + i] === x)) continue;
      out.push({ ref: sg.ref, he: sg.he, hlStart: m.index!, hlEnd: m.index! + m[0].length, enHtml: sg.enHtml });
      // every occurrence is read; one place per passage is kept after the sort (see the output)
    }
  }
  return out;
}
const BATCH = 40;
const MAX_TOKENS = 3000;
const OLD = path.join(PRIVATE, 'results', 'places-all');
// PLACES_FILE (rule tests, 18 Dec): a JSON file in PRIVATE_DIR, {"<card>": {"he", "meanings": [...], "places": [[ref, st,
//   en], ...]}}: exactly these places are read, with these meanings (the card's current reading list), for Core and
//   additions alike; OUT_DIR (in PRIVATE_DIR) then receives the readings, so the existing files are never overwritten.
const PLACES_FILE = (process.env.PLACES_FILE || '').trim();
const OUT = process.env.OUT_DIR ? path.join(PRIVATE, process.env.OUT_DIR) : ADDITIONS ? path.join(PRIVATE, 'results', 'additions', 'places-update') : path.join(PRIVATE, 'results', 'places-update');
const MEANINGS = (JSON.parse(process.env.MEANINGS || '{}') ?? {}) as Record<string, string[]>;
const API = 'https://api.anthropic.com/v1/messages/batches';
const HEAD = { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });

// batch price = half the normal price (per million tokens, input / output)
const PRICE: Record<string, [number, number]> = { opus: [15, 75], sonnet: [3, 15], haiku: [1, 5] };
const price = PRICE[Object.keys(PRICE).find((x) => MODEL.includes(x)) ?? 'sonnet'];
const costOf = (inp: number, out: number) => 0.5 * ((inp * price[0] + out * price[1]) / 1e6);

// ---------- corpus ----------
const fl = (t: unknown): string[] => (typeof t === 'string' ? [t] : Array.isArray(t) ? t.flatMap(fl) : []);
const DIR = path.join(PRIVATE, 'corpus', 'bavli');
const segs: OccSeg[] = [];
for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.he.json.gz')).sort()) {
  const t = f.slice(0, -11);
  const H = (JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, f))).toString('utf8')) as { text: unknown[] }).text;
  const E = (JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, `${t}.en.json.gz`))).toString('utf8')) as { text: unknown[] }).text;
  for (let a = 0; a < H.length; a++) {
    const hs = fl(H[a]);
    const es = fl(E[a]);
    if (!hs.length || hs.length !== es.length) continue;
    hs.forEach((h, k) => {
      const he = stripHtml(h);
      segs.push({ ref: `${t} ${Math.floor(a / 2) + 1}${a % 2 ? 'b' : 'a'}:${k + 1}`, he, enHtml: es[k], norm: ` ${normWord(he)} ` });
    });
  }
}
log(`${segs.length} segments`);

type Place = { ref: string; he: string; hlStart: number; hlEnd: number; enHtml: string };
const boldText = (html: string) => {
  const ch = richText(html);
  return boldRuns(ch).map((r) => ch.slice(r.start, r.end).map((c) => c.c).join('')).join(' | ');
};
/** the same prompt as places-all.ts, so answers are comparable and the cache is shared */
function promptOf(he: string, meanings: string[], batch: Place[]): string {
  const items = batch.map((c, i) => {
    const p = shortPhrase(c.he, c.hlStart, c.hlEnd, 6, 18);
    return { id: i + 1, aramaic: markOccurrence(c.he.slice(p.start, p.end), c.hlStart - p.start, c.hlEnd - p.start), english_bold: boldText(c.enHtml).slice(0, 260) };
  });
  const other = meanings.length + 1;
  return `The Talmud expression ${he} (marked ⟦ ⟧ below) has these meanings:
${meanings.map((m, i) => `${i + 1}. ${m}`).join('\n')}
${other}. another meaning, or the marked letters are another word (a name, a homograph)

For each place, give the number of the meaning the marked words have there, judging from the Aramaic and the literal (bold) part of the Koren-Steinsaltz English. If you cannot tell, give 0.
Reply only with JSON: [{"id": 1, "m": 2}, ...]

${JSON.stringify(items)}`;
}
const parse = (t: string, n: number, nMeanings: number) => {
  const by = new Map([...t.matchAll(/"id"\s*:\s*(\d+)\s*,\s*"m"\s*:\s*(\d+)/g)].map((x) => [Number(x[1]), Number(x[2])]));
  return Array.from({ length: n }, (_, i) => {
    const v = by.get(i + 1);
    return v && v >= 1 && v <= nMeanings + 1 ? v - 1 : null;
  });
};

/** The looser match of scripts/lexicon.ts (how the Lexique counts were made): ו/י optional in words of 3+ letters,
 *  final ם/ן alike, a short prefix allowed. Used only when the exact form is never found (a Core word with no places). */
function looseFind(term: string): Place[] {
  const tokens = normWord(term).split(' ').filter(Boolean);
  const glued = tokens.length > 1 && tokens[tokens.length - 1].length === 1;
  const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const isLoose = (t: string) => t.replace(/[וי]/g, '').length >= 3; // 3+ letters left (test 18 Dec: shorter words matched other words)
  const loose = tokens.some(isLoose);
  const tokRe = (t: string) => {
    if (!isLoose(t)) return esc(t);
    const core = [...t.replace(/[וי]/g, '')].map((c, i, a) => (i === a.length - 1 && (c === 'מ' || c === 'נ') ? '[מנ]' : c));
    return `[וי]*${core.join('[וי]*')}[וי]*`; // owner rule 17 Dec: every combination with/without yud and vav
  };
  const body = tokens.map((t, i) => (glued && i === tokens.length - 1 ? esc(t) : tokRe(t))).join(' ');
  const re = loose
    ? new RegExp(`(?:^| )([ודהבלכמש]{0,2})(${body})${glued ? '(?=[^ ])' : '(?= |$)'}`)
    : new RegExp(`(?:^| )([וד]{0,2})(${tokens.map(esc).join(' ')})${glued ? '(?=[^ ])' : '(?= |$)'}`);
  const out: Place[] = [];
  for (const sg of segs) {
    if (!re.test(sg.norm)) continue;
    const n = normalize(sg.he);
    const m = re.exec(n.text);
    if (!m) continue;
    const startNorm = m.index + (m[0].length - m[2].length);
    const start = n.map[startNorm];
    let end = n.map[startNorm + m[2].length - 1] + 1;
    while (end < sg.he.length && /[\u0591-\u05C7]/.test(sg.he[end])) end++;
    out.push({ ref: sg.ref, he: sg.he, hlStart: start, hlEnd: end, enHtml: sg.enHtml });
  }
  return out;
}

// ---------- what to read ----------
type Info = { gemaraForm?: string };
type Other = { text: string; ref?: string };
type Ev = { places?: { main?: { meaning: string }; alt?: Record<string, unknown> } };
type Dec = { status: string; meaning?: string; extras?: { text: string }[] };
const INFO = (LEXICON as unknown as { words: Record<string, Info> }).words;
const SRC = (SOURCES as unknown as { words: Record<string, { other?: Other[] }> }).words;
const EV = (EVIDENCE as unknown as { words: Record<string, Ev> }).words;
const DEC = (REVIEWS as unknown as { words: Record<string, Dec> }).words;
const norm = (s: string) => s.toLowerCase().trim();

type Job = { n: number | string; he: string; meanings: string[]; places: Place[]; keep: [string, number, number, number][]; total: number; why: string };
/** the vowels of each letter of the marked words, as in prefixKey (accents and meteg out, marks sorted); the dagesh of the
 *  first letter and a prefix ו / ד before the word are ignored; final letters alike */
const FIN: Record<string, string> = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
function vowelKey(s: string): string[] {
  const k = prefixKey(s.replace(/\u05C7/g, '\u05B8').replace(/[^\u05D0-\u05EA\u0591-\u05C7 ]/g, '')).map((x) => (FIN[x[0]] ?? x[0]) + x.slice(1));
  if (k.length) k[0] = k[0].replace('\u05BC', '');
  return k;
}
function sameVowels(found: string, want: string): boolean {
  const a = vowelKey(found), b = vowelKey(want);
  for (let cut = 0; cut <= Math.min(2, a.length - b.length); cut++) {
    const t = a.slice(cut);
    if (t.length !== b.length) continue;
    if (cut && !t.length) continue;
    const t0 = [t[0].replace('\u05BC', ''), ...t.slice(1)];
    if (t0.every((x, i) => x === b[i])) return true;
  }
  return false;
}
const jobs: Job[] = [];
if (PLACES_FILE) {
  const byRef = new Map(segs.map((x) => [x.ref, x]));
  const want = JSON.parse(fs.readFileSync(path.join(PRIVATE, PLACES_FILE), 'utf8')) as Record<string, { he: string; meanings: string[]; places: [string, number, number][] }>;
  for (const [card, w] of Object.entries(want)) {
    const all: Place[] = [];
    for (const [ref, st, en] of w.places) {
      const sg = byRef.get(ref);
      if (sg) all.push({ ref, he: sg.he, hlStart: st, hlEnd: en, enHtml: sg.enHtml });
    }
    if (all.length) jobs.push({ n: card, he: w.he, meanings: w.meanings, places: all, keep: [], total: all.length, why: `rule test: ${PLACES_FILE}` });
  }
}
if (ADDITIONS && !PLACES_FILE) {
  const RES = path.join(PRIVATE, 'results', 'additions');
  const ASRC = readJSON<{ words: Record<string, { other?: Other[] }> }>(path.join(RES, 'lexicon-sources.json'), { words: {} }).words;
  // the vowel rule is applied only where the same letters are ANOTHER card with other vowels (another addition or a Core
  // word, e.g. לֹא / לָא): those places belong to that card. Elsewhere places are found by letters, as in the Core sort,
  // and the sort itself puts a homograph in "another word" (construct forms like שְׁטַר, spellings like כׇּל stay in).
  const AW = additionWords(PRIVATE);
  const vk = (x: string) => vowelKey(x).join('|');
  const cards = [...AW.map((x) => ({ id: String(x.n), he: x.search })), ...(LEX as { words: { n: number; he: string }[] }).words.map((x) => ({ id: String(x.n), he: (INFO[x.n]?.gemaraForm || x.he).replace(/[?!.]/g, '') }))];
  const splitByVowels = new Set<string>();
  for (const a of AW) for (const c of cards) if (c.id !== String(a.n) && normWord(c.he) === normWord(a.search) && vk(c.he) !== vk(a.search)) splitByVowels.add(String(a.n));
  log(`vowel rule applied to ${splitByVowels.size} additions (same letters as another card): ${[...splitByVowels].join(', ')}`);
  for (const w of AW) {
    const id = String(w.n);
    if (ONLY.size && !ONLY.has(Number(w.id!.slice(1)))) continue;
    const sample = readJSON<{ groups: { meaning: string; other?: boolean }[] } | null>(path.join(RES, 'lexicon-places', `${id}.json`), null);
    const meanings: string[] = (sample?.groups ?? []).filter((g) => !g.other && !/^other word$/i.test(g.meaning)).map((g) => g.meaning);
    for (const m of [w.en, ...(ASRC[id]?.other ?? []).filter((o) => o.ref).map((o) => o.text)]) if (m && !meanings.some((x) => norm(x) === norm(m))) meanings.push(m);
    const all: Place[] = [];
    const t = normWord(w.search);
    let names = 0, otherVowels = 0;
    for (const sg of segs) {
      if (!sg.norm.includes(t)) continue;
      const m = findWord(sg.he, w.search);
      if (!m) continue;
      if (inName(sg.he.slice(m.start, m.end), sg.he.slice(m.end, m.end + 40))) { names++; continue; }
      // owner's rule: same letters with other vowels = another word (only a first-letter dagesh may differ)
      if (splitByVowels.has(id) && !sameVowels(sg.he.slice(m.start, m.end), w.search)) { otherVowels++; continue; }
      all.push({ ref: sg.ref, he: sg.he, hlStart: m.start, hlEnd: m.end, enHtml: sg.enHtml });
    }
    if (!all.length) { log(`${id} ${w.he}: no place found`); continue; }
    jobs.push({ n: id, he: w.search, meanings, places: all, keep: [], total: all.length, why: `addition · ${otherVowels} with other vowels left out${names ? ` · ${names} name places not read` : ''}` });
  }
}
for (const w of (ADDITIONS || PLACES_FILE ? [] : (LEX as { words: { n: number; he: string; en: string }[] }).words)) {
  const d = DEC[w.n];
  const main = d?.status === 'changed' && d.meaning ? d.meaning : w.en;
  const alts = [...new Set([...(d?.extras ?? []).map((x) => x.text), ...(SRC[w.n]?.other ?? []).filter((o) => o.ref).map((o) => o.text)])].filter((x) => norm(x) !== norm(main));
  const oldFile = path.join(OLD, `${w.n}.json`);
  const old = fs.existsSync(oldFile) ? (JSON.parse(fs.readFileSync(oldFile, 'utf8')) as { meanings: string[]; refs: [string, number, number, number][] }) : null;
  if (ONLY.size && !ONLY.has(w.n)) continue;
  const forms = [...new Set([w.he.replace(/[?!.]/g, '').trim(), INFO[w.n]?.gemaraForm, ...(FORMS[w.n] ?? [])].filter((x): x is string => !!x))];
  const all: Place[] = PREFIX.has(w.n) ? prefixPlaces(w.he) : [];
  const seen = new Set<string>(all.map((p) => p.ref));
  for (const term of PREFIX.has(w.n) ? [] : forms) {
    const t = normWord(term);
    for (const sg of segs) {
      if (seen.has(sg.ref) || !sg.norm.includes(t)) continue;
      const m = findWord(sg.he, term);
      if (m) { all.push({ ref: sg.ref, he: sg.he, hlStart: m.start, hlEnd: m.end, enHtml: sg.enHtml }); seen.add(sg.ref); }
    }
  }
  if (ONLY.size) {
    // the full current list: the old sorted meanings (main replaced when changed) + any meaning not in them
    const oldM = old ? old.meanings.slice(0, -1) : [];
    const mainOld = EV[w.n]?.places?.main?.meaning;
    const meanings = oldM.length ? [...oldM] : [main];
    if (oldM.length && d?.status === 'changed' && d.meaning && !oldM.some((m) => norm(m) === norm(d.meaning!))) {
      const mi = mainOld ? oldM.findIndex((m) => norm(m) === norm(mainOld)) : 0;
      meanings.splice(Math.max(mi, 0), 1, d.meaning);
    }
    if (MAIN_FIRST.has(w.n) && !meanings.some((m) => norm(m) === norm(main))) meanings.unshift(main);
    if (MEANINGS[String(w.n)]) meanings.splice(0, meanings.length, ...MEANINGS[String(w.n)]);
    const linked = new Set(Object.keys(EV[w.n]?.places?.alt ?? {}).map(norm));
    for (const a of alts) if (!linked.has(norm(a)) && !meanings.some((m) => norm(m) === norm(a))) meanings.push(a);
    if (!all.length) { log(`${w.n} ${w.he}: no place found in any form`); continue; }
    jobs.push({ n: w.n, he: w.he, meanings, places: all, keep: [], total: all.length, why: `spelling (${forms.join(' / ')})` });
    continue;
  }
  if (!old) {
    if (WORDSET === 'new') continue;
    if (!all.length) for (const term of forms) for (const p of looseFind(term)) if (!seen.has(p.ref)) { all.push(p); seen.add(p.ref); }
    if (!all.length) continue;
    jobs.push({ n: w.n, he: w.he, meanings: [main, ...alts], places: all, keep: [], total: all.length, why: 'missing' });
    continue;
  }
  if (WORDSET === 'missing') continue;
  const oldMeanings = old.meanings.slice(0, -1); // last = "another meaning or another word"
  const linked = new Set(Object.keys(EV[w.n]?.places?.alt ?? {}).map(norm));
  const newAlts = alts.filter((a) => !linked.has(norm(a)) && !oldMeanings.some((m) => norm(m) === norm(a)));
  const mainOld = EV[w.n]?.places?.main?.meaning;
  const mainChanged = d?.status === 'changed' && !!d.meaning && norm(d.meaning) !== norm(mainOld ?? '') && !oldMeanings.some((m) => norm(m) === norm(d.meaning!));
  if (!newAlts.length && !mainChanged) continue;
  // full current list: the old sorted meanings (the main one replaced when it changed) + the new ones
  const mi = mainOld ? oldMeanings.findIndex((m) => norm(m) === norm(mainOld)) : 0;
  const meanings = [...oldMeanings];
  if (mainChanged) meanings.splice(Math.max(mi, 0), 1, d!.meaning!);
  meanings.push(...newAlts);
    jobs.push({ n: w.n, he: w.he, meanings, places: all, keep: [], total: all.length, why: mainChanged ? 'main changed' : `${newAlts.length} new meaning(s)` });
}

// ---------- requests ----------
type Req = { id: string; n: number | string; prompt: string; places: Place[] };
const reqs: Req[] = [];
for (const j of jobs) {
  const todo = SAMPLE ? j.places.slice(0, SAMPLE) : j.places;
  for (let i = 0; i < todo.length; i += BATCH) {
    const b = todo.slice(i, i + BATCH);
    reqs.push({ id: `w${String(j.n).replace(/[^A-Za-z0-9]/g, '_')}-${i / BATCH}`, n: j.n, prompt: promptOf(j.he, j.meanings, b), places: b });
  }
}
const toRead = reqs.reduce((s, r) => s + r.places.length, 0);
// estimate before sending (input ≈ prompt length / 2.5 chars per token; output ≈ 12 tokens per place)
const est = reqs.reduce((s, r) => s + costOf(r.prompt.length / 2.5, r.places.length * 12), 0);
log(`set ${WORDSET}${SAMPLE ? ` · sample ${SAMPLE}/word` : ''}: ${jobs.length} words, ${toRead} places, ${reqs.length} requests · estimated $${est.toFixed(2)} (batch price)`);
for (const j of jobs) log(`  N° ${j.n} ${j.he}: ${j.why} · ${j.places.length} to read of ${j.total} · meanings: ${j.meanings.join(' | ')}`);
if (DRY) process.exit(0);
if (est > CAP) { log(`estimate above the cap of $${CAP}: nothing sent`); process.exit(1); }

async function main() {
  const answers = new Map<string, string>();
  const send = reqs.filter((r) => {
    const hit = cacheGet<{ text: string }>('claude', `${MODEL}|${MAX_TOKENS}|${r.prompt}`);
    if (hit) answers.set(r.id, hit.text);
    return !hit;
  });
  let inTok = 0, outTok = 0;
  if (send.length) {
    const res = await fetch(API, {
      method: 'POST', headers: HEAD,
      body: JSON.stringify({ requests: send.map((r) => ({ custom_id: r.id, params: { model: MODEL, max_tokens: MAX_TOKENS, messages: [{ role: 'user', content: r.prompt }] } })) }),
    });
    if (!res.ok) throw new Error(`batch create ${res.status} ${(await res.text()).slice(0, 300)}`);
    let b = (await res.json()) as { id: string; processing_status: string; results_url?: string };
    fs.writeFileSync(path.join(OUT, '_pending.json'), JSON.stringify({ id: b.id, set: WORDSET, sample: SAMPLE, sent: new Date().toISOString() }));
    log(`batch ${b.id} sent (${send.length} requests); waiting…`);
    for (let k = 0; b.processing_status !== 'ended'; k++) {
      if (k > 320) throw new Error(`batch ${b.id} still running after ~5 h (its id is in _pending.json)`);
      await sleep(60_000);
      const g = await fetch(`${API}/${b.id}`, { headers: HEAD });
      if (g.ok) b = await g.json();
    }
    const out = await fetch(b.results_url!, { headers: HEAD });
    const byId = new Map(send.map((r) => [r.id, r]));
    for (const line of (await out.text()).split('\n').filter(Boolean)) {
      const x = JSON.parse(line) as { custom_id: string; result: { type: string; message?: { content: { text?: string }[]; stop_reason?: string; usage?: { input_tokens: number; output_tokens: number } } } };
      if (x.result.type !== 'succeeded' || !x.result.message) { log(`${x.custom_id}: ${x.result.type}`); continue; }
      const m = x.result.message;
      const text = m.content.map((c) => c.text ?? '').join('');
      inTok += m.usage?.input_tokens ?? 0;
      outTok += m.usage?.output_tokens ?? 0;
      answers.set(x.custom_id, text);
      const r = byId.get(x.custom_id);
      if (r && m.stop_reason !== 'max_tokens') cachePut('claude', `${MODEL}|${MAX_TOKENS}|${r.prompt}`, { text });
    }
    fs.rmSync(path.join(OUT, '_pending.json'), { force: true });
  }
  const cost = costOf(inTok, outTok);
  const sorted = new Map<number | string, [string, number, number, number][]>();
  let answered = 0;
  for (const r of reqs) {
    const j = jobs.find((x) => x.n === r.n)!;
    const t = answers.get(r.id);
    if (!t) continue;
    parse(t, r.places.length, j.meanings.length).forEach((k, i) => {
      if (k == null) return;
      answered++;
      const p = r.places[i];
      (sorted.get(r.n) ?? sorted.set(r.n, []).get(r.n)!).push([p.ref, p.hlStart, p.hlEnd, k]);
    });
  }
  const per1000 = toRead ? (1000 * cost) / toRead : 0;
  const summary = { updated: new Date().toISOString(), set: ONLY.size ? `only ${[...ONLY].join(',')}` : WORDSET, sample: SAMPLE, model: MODEL, words: jobs.length, places: toRead, answered, inputTokens: inTok, outputTokens: outTok, costUSD: +cost.toFixed(4), per1000USD: +per1000.toFixed(4) };
  log(JSON.stringify(summary));
  if (SAMPLE) {
    fs.writeFileSync(path.join(OUT, `_sample-${WORDSET}.json`), JSON.stringify({ ...summary, words: jobs.map((j) => ({ n: j.n, he: j.he, why: j.why, meanings: j.meanings, toRead: j.places.length, total: j.total, sample: sorted.get(j.n) ?? [] })) }, null, 1));
    return;
  }
  for (const j of jobs) {
    let refs = [...j.keep, ...(sorted.get(j.n) ?? [])];
    if (PREFIX.has(j.n)) {
      // several joined words in one passage: keep the one read with the card's main meaning (index 0), else the first
      const by = new Map<string, [string, number, number, number]>();
      for (const r of refs) { const o = by.get(r[0]); if (!o || (o[3] !== 0 && r[3] === 0)) by.set(r[0], r); }
      refs = [...by.values()];
      j.total = new Set(j.places.map((p) => p.ref)).size;
    }
    fs.writeFileSync(path.join(OUT, `${j.n}.json`), JSON.stringify({ he: j.he, meanings: [...j.meanings, 'another meaning or another word'], total: j.total, refs, why: j.why }));
  }
  fs.writeFileSync(path.join(OUT, `_cost-${process.env.COST_TAG || (PREFIX.size ? 'prefix' : ONLY.size ? 'spelling' : WORDSET)}.json`), JSON.stringify(summary));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
