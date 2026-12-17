// Handoff step 1b, tie-break (owner's rule: a third read when two reads disagree). Every group where READ_A and READ_B of
// group-map.ts disagree (or one gave no answer) is read once more by a third model (READ_C), blind to the two answers.
// The final assignment is the majority of the three; three different answers → left open ("to": null, "open": true).
// Env: ANTHROPIC_API_KEY, PRIVATE_DIR, READ_C (default claude-fable-5-2), CAP_USD, DRY.
import fs from 'node:fs';
import path from 'node:path';
import { cacheGet, cachePut, PRIVATE } from './v4';
import { ADDITIONS } from './wordlist';
// WORDLIST=additions: results/additions/group-map (17 Dec). ONLY ("215,239" or "w001"): just these files. SUMMARY_TAG: as group-map.ts.
const ONLY = new Set((process.env.ONLY || '').split(',').map((x) => x.trim().replace(/^add:/, '')).filter(Boolean));
const SUMMARY = `_summary${process.env.SUMMARY_TAG ? `-${process.env.SUMMARY_TAG}` : ''}.json`;
const cid = (n: number | string) => `w${String(n).replace(/[^A-Za-z0-9_-]/g, '_')}`;

const KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const READ_C = process.env.READ_C || 'claude-fable-5-2';
const CAP = Number(process.env.CAP_USD || 5);
const DRY = process.env.DRY === '1';
const MAX_TOKENS = 3000;
const DIR = ADDITIONS ? path.join(PRIVATE, 'results', 'additions', 'group-map') : path.join(PRIVATE, 'results', 'group-map');
const API = 'https://api.anthropic.com/v1/messages/batches';
const HEAD = { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PRICE: Record<string, [number, number]> = { fable: [12.5, 62.5], opus: [2.5, 12.5], sonnet: [1, 5], haiku: [0.5, 2.5] };
const pr = PRICE[Object.keys(PRICE).find((x) => READ_C.includes(x)) ?? 'fable'];
const costOf = (i: number, o: number) => (i * pr[0] + o * pr[1]) / 1e6;

type G = { usage: string; places: number; to: string | null; agreed: boolean; readA?: { to: string; use: string } | null; readB?: { to: string; use: string } | null; readC?: { to: string; use: string } | null; open?: boolean };
type F = { n: number | string; he: string; main: string; alts: string[]; groups: G[] };
// the examples shown to READ_A/B are in their prompts; rebuild the same items from the cache-free source: re-read the prompt
// text saved by group-map.ts is not kept, so the third read sees the usage name, its size and the card's meanings only,
// plus up to 3 examples taken again from the places files (same order as group-map.ts).
import zlib from 'node:zlib';
import { stripHtml } from '../src/lib/hebrew';
import { boldRuns, markOccurrence, richText, shortPhrase } from '../src/lib/shared';
const fl = (t: unknown): string[] => (typeof t === 'string' ? [t] : Array.isArray(t) ? t.flatMap(fl) : []);
const BAV = path.join(PRIVATE, 'corpus', 'bavli');
const seg = new Map<string, { he: string; enHtml: string }>();
for (const f of fs.readdirSync(BAV).filter((x) => x.endsWith('.he.json.gz')).sort()) {
  const t = f.slice(0, -11);
  const H = (JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(BAV, f))).toString('utf8')) as { text: unknown[] }).text;
  const E = (JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(BAV, `${t}.en.json.gz`))).toString('utf8')) as { text: unknown[] }).text;
  for (let a = 0; a < H.length; a++) {
    const hs = fl(H[a]); const es = fl(E[a]);
    if (!hs.length || hs.length !== es.length) continue;
    hs.forEach((h, k) => seg.set(`${t} ${Math.floor(a / 2) + 1}${a % 2 ? 'b' : 'a'}:${k + 1}`, { he: stripHtml(h), enHtml: es[k] }));
  }
}
const boldText = (html: string) => { const ch = richText(html); return boldRuns(ch).map((r) => ch.slice(r.start, r.end).map((c) => c.c).join('')).join(' | '); };
function refsOf(n: number | string, usage: string): [string, number, number][] {
  const upd = ADDITIONS ? path.join(PRIVATE, 'results', 'additions', 'places-update', `${n}.json`) : path.join(PRIVATE, 'results', 'places-update', `${n}.json`);
  if (fs.existsSync(upd)) {
    const d = JSON.parse(fs.readFileSync(upd, 'utf8')) as { meanings?: string[]; refs: [string, number, number, number][] };
    if (d.meanings) { const i = d.meanings.indexOf(usage); return d.refs.filter((r) => r[3] === i).map((r) => [r[0], r[1], r[2]]); }
  }
  const d = JSON.parse(fs.readFileSync(path.join('public', 'data', 'lexicon-places', `${n}.json`), 'utf8')) as { groups: { meaning: string; places: { ref: string; hlStart: number; hlEnd: number }[] }[] };
  return (d.groups.find((g) => g.meaning === usage)?.places ?? []).map((p) => [p.ref, p.hlStart, p.hlEnd]);
}

const files = fs.readdirSync(DIR).filter((f) => (ADDITIONS ? /^add:w\d+\.json$/ : /^\d+\.json$/).test(f) && (!ONLY.size || ONLY.has(f.slice(0, -5).replace(/^add:/, '')))).map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')) as F);
const jobs: { f: F; idx: number[]; prompt: string }[] = [];
for (const f of files) {
  const idx = f.groups.map((g, i) => (g.agreed || g.to === 'OTHER' || g.to === 'EMPTY' ? -1 : i)).filter((i) => i >= 0);
  if (!idx.length) continue;
  const items = idx.map((i, k) => ({
    id: k + 1, usage: f.groups[i].usage, places: f.groups[i].places,
    examples: refsOf(f.n, f.groups[i].usage).slice(0, 4).flatMap((r) => {
      const s = seg.get(r[0]); if (!s) return [];
      const p = shortPhrase(s.he, r[1], r[2], 6, 18);
      return [{ aramaic: markOccurrence(s.he.slice(p.start, p.end), r[1] - p.start, r[2] - p.start), english_bold: boldText(s.enHtml).slice(0, 240) }];
    }),
  }));
  const prompt = `A vocabulary card for the Talmud expression ${f.he} has these meanings:
M. ${f.main}  (the card's main meaning)
${f.alts.map((a, i) => `A${i + 1}. ${a}`).join('\n') || '(no alternate meanings)'}

All its places in the Talmud were sorted into groups by usage. For each group below (its usage name, its number of places, and examples with the expression marked ⟦ ⟧ and the literal bold part of the Koren-Steinsaltz English), say which card meaning the group belongs to:
- "M" if these places are uses of the main meaning (the same sense, only a particular use or context of it);
- "A1", "A2"… if they are uses of that alternate meaning;
- "NEW" if they are a distinct sense of the same word that is not on the card;
- "OTHER" if the marked letters are another word there (a name, a homograph, a different word).
Judge the sense, not the wording. Also give "use": a short name (at most 6 words) of this particular use, for learners.
Reply only with JSON: [{"id": 1, "to": "M", "use": "..."}, ...]

${JSON.stringify(items)}`;
  jobs.push({ f, idx, prompt });
}
const est = jobs.reduce((s, j) => s + costOf(j.prompt.length / 2.5, 40 + 30 * j.idx.length), 0);
log(`${jobs.length} words, ${jobs.reduce((s, j) => s + j.idx.length, 0)} groups to break · estimated $${est.toFixed(2)} (${READ_C}, batch price)`);
if (DRY) process.exit(0);
if (est > CAP) { log(`estimate above the cap of $${CAP}: nothing sent`); process.exit(1); }

async function main() {
  const answers = new Map<number | string, string>();
  const send = jobs.filter((j) => { const h = cacheGet<{ text: string }>('claude', `${READ_C}|${MAX_TOKENS}|${j.prompt}`); if (h) answers.set(j.f.n, h.text); return !h; });
  let inTok = 0, outTok = 0;
  if (send.length) {
    const res = await fetch(API, { method: 'POST', headers: HEAD, body: JSON.stringify({ requests: send.map((j) => ({ custom_id: cid(j.f.n), params: { model: READ_C, max_tokens: MAX_TOKENS, messages: [{ role: 'user', content: j.prompt }] } })) }) });
    if (!res.ok) throw new Error(`batch create ${res.status} ${(await res.text()).slice(0, 300)}`);
    let b = (await res.json()) as { id: string; processing_status: string; results_url?: string };
    log(`${READ_C}: batch ${b.id} sent (${send.length} requests)`);
    for (let k = 0; b.processing_status !== 'ended'; k++) {
      if (k > 320) throw new Error(`batch ${b.id} still running after ~5 h`);
      await sleep(60_000);
      const g = await fetch(`${API}/${b.id}`, { headers: HEAD });
      if (g.ok) b = await g.json();
    }
    const out = await fetch(b.results_url!, { headers: HEAD });
    const by = new Map(send.map((j) => [cid(j.f.n), j]));
    for (const line of (await out.text()).split('\n').filter(Boolean)) {
      const x = JSON.parse(line) as { custom_id: string; result: { type: string; message?: { content: { text?: string }[]; stop_reason?: string; usage?: { input_tokens: number; output_tokens: number } } } };
      if (x.result.type !== 'succeeded' || !x.result.message) { log(`${x.custom_id}: ${x.result.type}`); continue; }
      const m = x.result.message; const text = m.content.map((c) => c.text ?? '').join('');
      inTok += m.usage?.input_tokens ?? 0; outTok += m.usage?.output_tokens ?? 0;
      const j = by.get(x.custom_id)!; answers.set(j.f.n, text);
      if (m.stop_reason !== 'max_tokens') cachePut('claude', `${READ_C}|${MAX_TOKENS}|${j.prompt}`, { text });
    }
  }
  let settled = 0, open = 0;
  const left: unknown[] = [];
  for (const j of jobs) {
    const t = answers.get(j.f.n) ?? '';
    const got = new Map<number, { to: string; use: string }>();
    for (const x of t.matchAll(/\{\s*"id"\s*:\s*(\d+)\s*,\s*"to"\s*:\s*"([^"]+)"\s*,\s*"use"\s*:\s*"((?:[^"\\]|\\.)*)"\s*\}/g)) got.set(Number(x[1]), { to: x[2].trim().toUpperCase(), use: x[3] });
    j.idx.forEach((gi, k) => {
      const g = j.f.groups[gi]; const c = got.get(k + 1) ?? null;
      g.readC = c;
      const votes = [g.readA?.to, g.readB?.to, c?.to].filter(Boolean) as string[];
      const top = [...new Set(votes)].map((v) => [v, votes.filter((x) => x === v).length] as const).sort((a, b) => b[1] - a[1])[0];
      if (top && top[1] >= 2) { g.to = top[0]; g.open = false; settled++; }
      else { g.to = null; g.open = true; open++; left.push({ n: j.f.n, he: j.f.he, usage: g.usage, places: g.places, A: g.readA?.to, B: g.readB?.to, C: c?.to }); }
    });
    fs.writeFileSync(path.join(DIR, `${j.f.n}.json`), JSON.stringify(j.f, null, 1));
  }
  const s = JSON.parse(fs.readFileSync(path.join(DIR, SUMMARY), 'utf8'));
  Object.assign(s, { tieBreak: { model: READ_C, groups: settled + open, settled, open, costUSD: +costOf(inTok, outTok).toFixed(4), left } });
  fs.writeFileSync(path.join(DIR, SUMMARY), JSON.stringify(s, null, 1));
  log(JSON.stringify({ settled, open, cost: costOf(inTok, outTok) }));
}
main().catch((e) => { console.error(e); process.exit(1); });
