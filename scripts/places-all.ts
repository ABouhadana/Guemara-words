// "All places" for every Core word (owner, 2026-12-13: option C, every place, cap $300).
// Every place of the word in the Bavli is sorted into the meanings found by the last run (its sampled places,
// public/data/lexicon-places/<n>.json), or "another meaning / another word". Claude reads 40 places per call:
// the marked words in a short Aramaic phrase and the literal (bold) part of the Koren-Steinsaltz English.
// Output per word (compact: references and the word's position; the sentence is loaded when opened):
//   PRIVATE_DIR/results/places-all/<n>.json  { meanings: [...], refs: [[ref, hlStart, hlEnd, meaningIndex], ...] }
// Env: ANTHROPIC_API_KEY, PRIVATE_DIR, CLAUDE_MODEL, LEX_WORDS ("1-125"), SAMPLE (places per word, to measure),
//      CAP_USD (stops before going over).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import LEX from '../src/data/lexique-500.json';
import { findWord, normWord, stripHtml } from '../src/lib/hebrew';
import { boldRuns, markOccurrence, richText, shortPhrase } from '../src/lib/shared';
import type { LexPlaces } from '../src/lib/lexicon';
import type { OccSeg } from './corpus';
import { cacheGet, cachePut, countStep, PRIVATE, stepCost } from './v4';

const KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const ONLY = (process.env.LEX_WORDS || '1-500').trim();
const SAMPLE = Number(process.env.SAMPLE || 0);
const CAP = Number(process.env.CAP_USD || 300);
const BATCH = 40;
const OUT = path.join(PRIVATE, 'results', 'places-all');
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const spent = () => Object.values(stepCost()).reduce((a, b) => a + b, 0);
fs.mkdirSync(OUT, { recursive: true });

let active = 0;
const waiting: (() => void)[] = [];
async function ask(prompt: string, maxTokens: number): Promise<string> {
  const k = `${MODEL}|${maxTokens}|${prompt}`;
  const hit = cacheGet<{ text: string }>('claude', k);
  if (hit) return countStep('places-all', MODEL, true), hit.text;
  if (active >= 6) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    if (spent() > CAP) throw new Error(`cap of $${CAP} reached`);
    for (let attempt = 1; ; attempt++) {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
        signal: AbortSignal.timeout(300_000),
      }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }) as unknown as Response);
      if (res.ok) {
        const d = (await res.json()) as { content: { text?: string }[]; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number } };
        const text = d.content.map((c) => c.text ?? '').join('');
        countStep('places-all', MODEL, false, d.usage?.input_tokens ?? 0, d.usage?.output_tokens ?? 0);
        if (d.stop_reason !== 'max_tokens') cachePut('claude', k, { text });
        return text;
      }
      const body = await res.text().catch(() => '');
      if (attempt >= 6 || [400, 401, 403, 404].includes(res.status)) throw new Error(`Claude ${res.status} ${body.slice(0, 200)}`);
      await sleep(10_000 * attempt);
    }
  } finally {
    active--;
    waiting.shift()?.();
  }
}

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

const boldText = (html: string) => {
  const ch = richText(html);
  return boldRuns(ch).map((r) => ch.slice(r.start, r.end).map((c) => c.c).join('')).join(' | ');
};
const range = (s: string) => {
  const out = new Set<number>();
  for (const part of s.split(',')) {
    const [a, b] = part.split('-').map(Number);
    for (let i = a; i <= (b || a); i++) out.add(i);
  }
  return out;
};

type Place = { ref: string; he: string; hlStart: number; hlEnd: number; enHtml: string };
async function sortBatch(he: string, meanings: string[], batch: Place[]): Promise<(number | null)[]> {
  const items = batch.map((c, i) => {
    const p = shortPhrase(c.he, c.hlStart, c.hlEnd, 6, 18);
    return { id: i + 1, aramaic: markOccurrence(c.he.slice(p.start, p.end), c.hlStart - p.start, c.hlEnd - p.start), english_bold: boldText(c.enHtml).slice(0, 260) };
  });
  const other = meanings.length + 1;
  const prompt = `The Talmud expression ${he} (marked ⟦ ⟧ below) has these meanings:
${meanings.map((m, i) => `${i + 1}. ${m}`).join('\n')}
${other}. another meaning, or the marked letters are another word (a name, a homograph)

For each place, give the number of the meaning the marked words have there, judging from the Aramaic and the literal (bold) part of the Koren-Steinsaltz English. If you cannot tell, give 0.
Reply only with JSON: [{"id": 1, "m": 2}, ...]

${JSON.stringify(items)}`;
  const t = await ask(prompt, 3000);
  // read item by item (a reply cut short still gives the items before the cut)
  const by = new Map([...t.matchAll(/"id"\s*:\s*(\d+)\s*,\s*"m"\s*:\s*(\d+)/g)].map((x) => [Number(x[1]), Number(x[2])]));
  return batch.map((_, i) => {
    const v = by.get(i + 1);
    return v && v >= 1 && v <= other ? v - 1 : null; // index into meanings; meanings.length = "another"
  });
}

async function main() {
  const want = range(ONLY);
  const words = (LEX as { words: { n: number; he: string }[] }).words.filter((w) => want.has(w.n));
  let places = 0;
  for (const w of words) {
    const file = path.join(OUT, `${w.n}.json`);
    if (fs.existsSync(file) && !SAMPLE) continue; // done in an earlier run
    const lpFile = path.join('public', 'data', 'lexicon-places', `${w.n}.json`);
    if (!fs.existsSync(lpFile)) continue;
    const lp = JSON.parse(fs.readFileSync(lpFile, 'utf8')) as LexPlaces & { byAligner?: number };
    const groups = lp.groups.filter((g) => !g.other);
    const meanings = groups.map((g) => g.meaning);
    if (!meanings.length) continue;
    // the places already sorted by Claude in the last run keep their meaning
    const known = new Map<string, number>();
    if (!lp.byAligner) lp.groups.forEach((g) => g.places.forEach((p) => known.set(p.ref, g.other ? meanings.length : meanings.indexOf(g.meaning))));
    const term = w.he.replace(/[?!]/g, '').trim();
    const t = normWord(term);
    const all: Place[] = [];
    for (const sg of segs) {
      if (!sg.norm.includes(t)) continue;
      const m = findWord(sg.he, term);
      if (m) all.push({ ref: sg.ref, he: sg.he, hlStart: m.start, hlEnd: m.end, enHtml: sg.enHtml });
    }
    const todo = all.filter((p) => !known.has(p.ref)).slice(0, SAMPLE || Infinity);
    if (process.env.COUNT === '1') { places += todo.length; console.log('COUNT', w.n, todo.length); continue; }
    const res = new Map<string, number | null>();
    const jobs: Promise<void>[] = [];
    for (let i = 0; i < todo.length; i += BATCH) {
      const b = todo.slice(i, i + BATCH);
      jobs.push(sortBatch(w.he, meanings, b).then((r) => b.forEach((p, j) => res.set(p.ref, r[j]))).catch((e) => { log(`N° ${w.n}: ${(e as Error).message}`); }));
    }
    await Promise.all(jobs);
    if (spent() > CAP) { log(`cap of $${CAP} reached at N° ${w.n}: stopping (results so far kept)`); break; }
    const refs: [string, number, number, number][] = [];
    for (const p of all) {
      const k = known.has(p.ref) ? known.get(p.ref)! : res.get(p.ref);
      if (k != null && k >= 0) refs.push([p.ref, p.hlStart, p.hlEnd, k]);
    }
    places += todo.length;
    if (!SAMPLE) fs.writeFileSync(file, JSON.stringify({ he: w.he, meanings: [...meanings, 'another meaning or another word'], total: all.length, refs }));
    const got = todo.filter((p) => res.get(p.ref) != null).length;
    log(`N° ${w.n} ${w.he}: ${all.length} places, ${todo.length} sorted now (${got} answered), ${refs.length} with a meaning · $${spent().toFixed(2)}`);
  }
  log(`places sorted ${places} · cost $${spent().toFixed(2)} · per 1,000 places $${places ? ((1000 * spent()) / places).toFixed(2) : '–'}`);
  fs.writeFileSync(path.join(OUT, `_cost-${ONLY.replace(/[^0-9-]/g, '_')}${SAMPLE ? '-sample' : ''}.json`), JSON.stringify({ updated: new Date().toISOString(), places, cost: stepCost() }));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
