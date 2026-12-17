// Handoff step 1b (owner, 17 Dec 2026): "All places" groups → the card's meanings.
// The 13 Dec / 17 Dec sorts grouped every place of a Core word by fine USAGE ("what is the reason?", "what is X?"…), so
// one card meaning is split over several groups and only one of them was taken as "main". Here every group is assigned to
// one of: M (a use of the card's main meaning) · A<k> (a use of one of its alternates, kept or proposed) · NEW (a distinct
// meaning not on the card: a possible new alternate) · OTHER (another word, a name, a homograph). The usage name is kept as a
// short label inside the meaning. Two independent reads by two different models (READ_A, READ_B); disagreements are listed.
// Env: ANTHROPIC_API_KEY, PRIVATE_DIR, READ_A (default sonnet), READ_B (default opus), CAP_USD, DRY (1 = estimate only),
//      ONLY ("1,26,…" = just these words), EXAMPLES (places shown per group, default 3).
// Output: PRIVATE_DIR/results/group-map/<n>.json + _summary.json (cost, disagreements).
// WORDLIST=additions (17 Dec): the 178 proposed additions — groups from results/additions/places-update/add:wNNN.json,
//   main = the addition's meaning, alternates = its proposed alternates (results/additions/lexicon-sources.json);
//   output results/additions/group-map/. ONLY then takes ids ("w001,w017"). SUMMARY_TAG names the summary
//   (_summary-<tag>.json) so a partial run (e.g. ONLY of a few Core words) never overwrites the full run's summary.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import LEX from '../src/data/lexique-500.json';
import SOURCES from '../public/data/lexicon-sources.json';
import REVIEWS from '../public/data/lexicon-reviews.json';
import LEXICON from '../public/data/lexicon.json';
import { stripHtml } from '../src/lib/hebrew';
import { boldRuns, markOccurrence, richText, shortPhrase } from '../src/lib/shared';
import { cacheGet, cachePut, PRIVATE } from './v4';
import { ADDITIONS, additionWords } from './wordlist';

const KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const READ_A = process.env.READ_A || 'claude-sonnet-5-5';
const READ_B = process.env.READ_B || 'claude-opus-5-5';
const CAP = Number(process.env.CAP_USD || 12);
const DRY = process.env.DRY === '1';
const EXAMPLES = Number(process.env.EXAMPLES || 3);
const ONLY = new Set((process.env.ONLY || '').split(',').map((x) => x.trim().replace(/^add:/, '')).filter(Boolean));
const SUMMARY = `_summary${process.env.SUMMARY_TAG ? `-${process.env.SUMMARY_TAG}` : ''}.json`;
const cid = (n: number | string) => `w${String(n).replace(/[^A-Za-z0-9_-]/g, '_')}`;
const REMOVED = new Set([237]); // owner, 17 Dec: a prefix has no place on a card
const MAX_TOKENS = 4000;
const OUT = ADDITIONS ? path.join(PRIVATE, 'results', 'additions', 'group-map') : path.join(PRIVATE, 'results', 'group-map');
const API = 'https://api.anthropic.com/v1/messages/batches';
const HEAD = { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });
// batch price = half the list price, per million tokens (input, output)
const PRICE: Record<string, [number, number]> = { opus: [2.5, 12.5], sonnet: [1, 5], haiku: [0.5, 2.5] };
const priceOf = (m: string) => PRICE[Object.keys(PRICE).find((x) => m.includes(x)) ?? 'opus'];
const costOf = (m: string, i: number, o: number) => (i * priceOf(m)[0] + o * priceOf(m)[1]) / 1e6;

// ── the Bavli text, by reference ──
const fl = (t: unknown): string[] => (typeof t === 'string' ? [t] : Array.isArray(t) ? t.flatMap(fl) : []);
const DIR = path.join(PRIVATE, 'corpus', 'bavli');
const seg = new Map<string, { he: string; enHtml: string }>();
for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.he.json.gz')).sort()) {
  const t = f.slice(0, -11);
  const H = (JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, f))).toString('utf8')) as { text: unknown[] }).text;
  const E = (JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, `${t}.en.json.gz`))).toString('utf8')) as { text: unknown[] }).text;
  for (let a = 0; a < H.length; a++) {
    const hs = fl(H[a]);
    const es = fl(E[a]);
    if (!hs.length || hs.length !== es.length) continue;
    hs.forEach((h, k) => seg.set(`${t} ${Math.floor(a / 2) + 1}${a % 2 ? 'b' : 'a'}:${k + 1}`, { he: stripHtml(h), enHtml: es[k] }));
  }
}
const boldText = (html: string) => {
  const ch = richText(html);
  return boldRuns(ch).map((r) => ch.slice(r.start, r.end).map((c) => c.c).join('')).join(' | ');
};

// ── the card's meanings and its groups of places ──
type Ref = [string, number, number];
type Group = { label: string; count: number; refs: Ref[]; otherWord: boolean };
const W = ((SOURCES as unknown as { words?: Record<string, { other?: { text: string }[] }> }).words ?? SOURCES) as Record<string, { other?: { text: string }[] }>;
const RV = (REVIEWS as unknown as { words: Record<string, { checked?: string; extras?: { text: string }[] }> }).words;
const LX = (LEXICON as unknown as { words: Record<string, { gemaraForm?: string }> }).words;
function groupsOf(n: number | string): Group[] | null {
  const upd = ADDITIONS ? path.join(PRIVATE, 'results', 'additions', 'places-update', `${n}.json`) : path.join(PRIVATE, 'results', 'places-update', `${n}.json`);
  if (fs.existsSync(upd)) {
    const d = JSON.parse(fs.readFileSync(upd, 'utf8')) as { meanings?: string[]; refs: [string, number, number, number][] };
    if (d.meanings) {
      return d.meanings.map((label, i) => {
        const refs = d.refs.filter((r) => r[3] === i).map((r) => [r[0], r[1], r[2]] as Ref);
        return { label, count: refs.length, refs, otherWord: /^another meaning or another word$/.test(label) };
      });
    }
  }
  const f = path.join('public', 'data', 'lexicon-places', `${n}.json`);
  if (ADDITIONS || !fs.existsSync(f)) return null;
  const d = JSON.parse(fs.readFileSync(f, 'utf8')) as { groups: { meaning: string; other?: boolean; places: { ref: string; hlStart: number; hlEnd: number }[] }[] };
  return d.groups.map((g) => ({ label: g.meaning, count: g.places.length, refs: g.places.map((p) => [p.ref, p.hlStart, p.hlEnd] as Ref), otherWord: !!g.other }));
}
const norm = (t: string) => t.toLowerCase().replace(/[^a-z ]/g, '').trim();

type Job = { n: number | string; he: string; main: string; alts: string[]; groups: Group[]; prompt: string };
const jobs: Job[] = [];
// the words: Core (number, reviewed meaning, review extras + sources' alternates) or the additions (id, meaning, proposed alternates)
const ASRC = ADDITIONS
  ? ((JSON.parse(fs.readFileSync(path.join(PRIVATE, 'results', 'additions', 'lexicon-sources.json'), 'utf8')) as { words: Record<string, { other?: { text: string; ref?: string }[] }> }).words)
  : {};
const WORDS: { n: number | string; he: string; main: string; altTexts: string[] }[] = ADDITIONS
  ? additionWords(PRIVATE).filter((w) => !ONLY.size || ONLY.has(w.id!)).map((w) => ({ n: w.n, he: w.search, main: w.en, altTexts: (ASRC[String(w.n)]?.other ?? []).filter((o) => o.ref).map((o) => o.text) }))
  : (LEX as { words: { n: number; he: string; en: string }[] }).words
      .filter((w) => !REMOVED.has(w.n) && (!ONLY.size || ONLY.has(String(w.n))))
      .map((w) => {
        const rv = RV[String(w.n)] ?? {};
        return { n: w.n, he: LX[String(w.n)]?.gemaraForm || w.he, main: rv.checked || w.en, altTexts: [...(rv.extras ?? []).map((x) => x.text), ...(W[String(w.n)]?.other ?? []).map((x) => x.text)] };
      });
for (const w of WORDS) {
  const groups = groupsOf(w.n);
  if (!groups) { log(`N° ${w.n}: no places file`); continue; }
  const main = w.main;
  const alts: string[] = [];
  for (const t of w.altTexts) {
    if (!alts.some((a) => norm(a) === norm(t)) && norm(t) !== norm(main)) alts.push(t);
  }
  const he = w.he;
  const items = groups.filter((g) => !g.otherWord && g.count > 0).map((g, i) => ({
    id: i + 1, usage: g.label, places: g.count,
    examples: g.refs.slice(0, EXAMPLES).flatMap((r) => {
      const s = seg.get(r[0]);
      if (!s) return [];
      const p = shortPhrase(s.he, r[1], r[2], 6, 18);
      return [{ aramaic: markOccurrence(s.he.slice(p.start, p.end), r[1] - p.start, r[2] - p.start), english_bold: boldText(s.enHtml).slice(0, 240) }];
    }),
  }));
  if (!items.length) continue;
  const prompt = `A vocabulary card for the Talmud expression ${he} has these meanings:
M. ${main}  (the card's main meaning)
${alts.map((a, i) => `A${i + 1}. ${a}`).join('\n') || '(no alternate meanings)'}

All its places in the Talmud were sorted into groups by usage. For each group (its usage name, its number of places, and examples with the expression marked ⟦ ⟧ and the literal bold part of the Koren-Steinsaltz English), say which card meaning the group belongs to:
- "M" if these places are uses of the main meaning (the same sense, only a particular use or context of it);
- "A1", "A2"… if they are uses of that alternate meaning;
- "NEW" if they are a distinct sense of the same word that is not on the card;
- "OTHER" if the marked letters are another word there (a name, a homograph, a different word).
Judge the sense, not the wording. Also give "use": a short name (at most 6 words) of this particular use, for learners.
Reply only with JSON: [{"id": 1, "to": "M", "use": "..."}, ...]

${JSON.stringify(items)}`;
  jobs.push({ n: w.n, he, main, alts, groups, prompt });
}
const est = (m: string) => jobs.reduce((s, j) => s + costOf(m, j.prompt.length / 2.5, 40 + 25 * j.groups.length), 0);
const total = est(READ_A) + est(READ_B);
log(`${jobs.length} words, ${jobs.reduce((s, j) => s + j.groups.filter((g) => !g.otherWord && g.count).length, 0)} groups · estimated $${est(READ_A).toFixed(2)} (${READ_A}) + $${est(READ_B).toFixed(2)} (${READ_B}) = $${total.toFixed(2)} (batch price)`);
if (DRY) process.exit(0);
if (total > CAP) { log(`estimate above the cap of $${CAP}: nothing sent`); process.exit(1); }

async function batch(model: string): Promise<{ answers: Map<number, string>; cost: number }> {
  const answers = new Map<number | string, string>();
  const send = jobs.filter((j) => {
    const hit = cacheGet<{ text: string }>('claude', `${model}|${MAX_TOKENS}|${j.prompt}`);
    if (hit) answers.set(j.n, hit.text);
    return !hit;
  });
  let inTok = 0, outTok = 0;
  if (send.length) {
    const res = await fetch(API, { method: 'POST', headers: HEAD, body: JSON.stringify({ requests: send.map((j) => ({ custom_id: cid(j.n), params: { model, max_tokens: MAX_TOKENS, messages: [{ role: 'user', content: j.prompt }] } })) }) });
    if (!res.ok) throw new Error(`batch create ${res.status} ${(await res.text()).slice(0, 300)}`);
    let b = (await res.json()) as { id: string; processing_status: string; results_url?: string };
    fs.writeFileSync(path.join(OUT, `_pending-${model}.json`), JSON.stringify({ id: b.id, sent: new Date().toISOString() }));
    log(`${model}: batch ${b.id} sent (${send.length} requests)`);
    for (let k = 0; b.processing_status !== 'ended'; k++) {
      if (k > 320) throw new Error(`batch ${b.id} still running after ~5 h`);
      await sleep(60_000);
      const g = await fetch(`${API}/${b.id}`, { headers: HEAD });
      if (g.ok) b = await g.json();
    }
    const out = await fetch(b.results_url!, { headers: HEAD });
    const byN = new Map(send.map((j) => [cid(j.n), j]));
    for (const line of (await out.text()).split('\n').filter(Boolean)) {
      const x = JSON.parse(line) as { custom_id: string; result: { type: string; message?: { content: { text?: string }[]; stop_reason?: string; usage?: { input_tokens: number; output_tokens: number } } } };
      if (x.result.type !== 'succeeded' || !x.result.message) { log(`${x.custom_id}: ${x.result.type}`); continue; }
      const m = x.result.message;
      const text = m.content.map((c) => c.text ?? '').join('');
      inTok += m.usage?.input_tokens ?? 0;
      outTok += m.usage?.output_tokens ?? 0;
      const j = byN.get(x.custom_id)!;
      answers.set(j.n, text);
      if (m.stop_reason !== 'max_tokens') cachePut('claude', `${model}|${MAX_TOKENS}|${j.prompt}`, { text });
    }
    fs.rmSync(path.join(OUT, `_pending-${model}.json`), { force: true });
  }
  return { answers, cost: costOf(model, inTok, outTok) };
}
type Ans = { to: string; use: string };
function parse(t: string | undefined, nAlts: number): Map<number, Ans> {
  const out = new Map<number, Ans>();
  if (!t) return out;
  for (const x of t.matchAll(/\{\s*"id"\s*:\s*(\d+)\s*,\s*"to"\s*:\s*"([^"]+)"\s*,\s*"use"\s*:\s*"((?:[^"\\]|\\.)*)"\s*\}/g)) {
    const to = x[2].trim().toUpperCase();
    const ok = to === 'M' || to === 'NEW' || to === 'OTHER' || (/^A(\d+)$/.test(to) && Number(to.slice(1)) >= 1 && Number(to.slice(1)) <= nAlts);
    if (ok) out.set(Number(x[1]), { to, use: x[3] });
  }
  return out;
}

async function main() {
  const [A, B] = await Promise.all([batch(READ_A), batch(READ_B)]);
  let agree = 0, differ = 0, missing = 0;
  const disagreements: unknown[] = [];
  const mainNow: { n: number | string; main: string; places: number; groups: number }[] = [];
  for (const j of jobs) {
    const a = parse(A.answers.get(j.n), j.alts.length);
    const b = parse(B.answers.get(j.n), j.alts.length);
    let id = 0;
    const groups = j.groups.map((g) => {
      if (g.otherWord || !g.count) return { usage: g.label, places: g.count, to: g.otherWord ? 'OTHER' : 'EMPTY', agreed: true };
      id++;
      const x = a.get(id), y = b.get(id);
      if (!x || !y) { missing++; return { usage: g.label, places: g.count, readA: x ?? null, readB: y ?? null, to: null, agreed: false }; }
      const same = x.to === y.to;
      if (same) agree++; else { differ++; disagreements.push({ n: j.n, he: j.he, usage: g.label, places: g.count, readA: x.to, readB: y.to }); }
      return { usage: g.label, places: g.count, readA: x, readB: y, to: same ? x.to : null, agreed: same };
    });
    const m = groups.filter((g) => g.to === 'M');
    mainNow.push({ n: j.n, main: j.main, places: m.reduce((s, g) => s + g.places, 0), groups: m.length });
    fs.writeFileSync(path.join(OUT, `${j.n}.json`), JSON.stringify({ n: j.n, he: j.he, main: j.main, alts: j.alts, groups }, null, 1));
  }
  const summary = { updated: new Date().toISOString(), readA: READ_A, readB: READ_B, words: jobs.length, agree, differ, missing, costUSD: +(A.cost + B.cost).toFixed(4), costA: +A.cost.toFixed(4), costB: +B.cost.toFixed(4), disagreements, mainWithNoPlaces: mainNow.filter((x) => !x.places) };
  fs.writeFileSync(path.join(OUT, SUMMARY), JSON.stringify(summary, null, 1));
  log(JSON.stringify({ ...summary, disagreements: disagreements.length, mainWithNoPlaces: summary.mainWithNoPlaces.length }));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
