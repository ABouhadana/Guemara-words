// Fuller "All places" lists without AI (owner, 2026-12-12/13: "try the free method first").
// The last run sorted up to 30 sampled places of each Core word by meaning (Claude). Here every place of the word in
// the Bavli is sorted the same way by the statistical aligner: the English words it links to the word in each
// sentence are compared with those of each meaning's sampled places. It is trusted only for the words where it puts
// the sampled places back in their own meaning ≥ 95% of the time (leave-one-out) and decides for ≥ 80% of them.
// MODE=measure (default) only reports; MODE=apply also writes the fuller lists and the evidence counts.
// Env: PRIVATE_DIR (corpus), MODE, MAX_PER_WORD (default 250).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import LEX from '../src/data/lexique-500.json';
import { findWord, normWord, stripHtml } from '../src/lib/hebrew';
import type { LexEvidence, LexPlace, LexPlaces } from '../src/lib/lexicon';
import { buildAligner } from './aligner';
import type { OccSeg, Occurrences } from './corpus';

const PRIVATE = process.env.PRIVATE_DIR || 'private';
const MODE = process.env.MODE || 'measure';
const MAX = Number(process.env.MAX_PER_WORD || 250);
const PLACES = path.join('public', 'data', 'lexicon-places');
const EVID = path.join('public', 'data', 'lexicon-evidence.json');
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const tractateOf = (ref: string) => ref.replace(/ \d+[ab](:\d+)?$/, '');

const occ: Occurrences = { tractates: [] };
const fl = (t: unknown): string[] => (typeof t === 'string' ? [t] : Array.isArray(t) ? t.flatMap(fl) : []);
const DIR = path.join(PRIVATE, 'corpus', 'bavli');
for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.he.json.gz'))) {
  const t = f.slice(0, -11);
  const H = (JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, f))).toString('utf8')) as { text: unknown[] }).text;
  const E = (JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, `${t}.en.json.gz`))).toString('utf8')) as { text: unknown[] }).text;
  const segs: OccSeg[] = [];
  for (let a = 0; a < H.length; a++) {
    const hs = fl(H[a]);
    const es = fl(E[a]);
    if (!hs.length || hs.length !== es.length) continue;
    hs.forEach((h, k) => {
      const he = stripHtml(h);
      segs.push({ ref: `${t} ${Math.floor(a / 2) + 1}${a % 2 ? 'b' : 'a'}:${k + 1}`, he, enHtml: es[k], norm: ` ${normWord(he)} ` });
    });
  }
  occ.tractates.push({ name: t, norm: segs.map((s) => s.norm).join(''), segs });
}
const al = buildAligner(occ, log);

type Sig = Map<string, number>[];
const linkedOf = (p: LexPlace) => al.linked(p.he, p.hlStart, p.hlEnd, p.enHtml).slice(0, 3).map((x) => x.toLowerCase());
/** the meaning whose sampled places share the most linked English words with this place (null: cannot tell) */
function classify(words: string[], sig: Sig, sizes: number[]): number | null {
  if (!words.length) return null;
  const scores = sig.map((m, i) => words.reduce((t, w) => t + (m.get(w) ?? 0), 0) / Math.max(1, sizes[i]));
  const best = Math.max(...scores);
  if (best <= 0) return null;
  const top = scores.map((s, i) => [s, i] as const).filter(([s]) => s === best);
  if (top.length > 1) return null;
  const second = Math.max(...scores.filter((_, i) => i !== top[0][1]), 0);
  return best >= second * 1.5 ? top[0][1] : null; // a clear winner only
}

const words = (LEX as { words: { n: number; he: string }[] }).words;
const evidence = JSON.parse(fs.readFileSync(EVID, 'utf8')) as { words: Record<string, LexEvidence> };
const report: { n: number; sampled: number; acc: number; cov: number; trusted: boolean; added?: number }[] = [];
for (const w of words) {
  const file = path.join(PLACES, `${w.n}.json`);
  if (!fs.existsSync(file)) continue;
  const lp = JSON.parse(fs.readFileSync(file, 'utf8')) as LexPlaces & { byAligner?: number };
  if (lp.byAligner) continue; // already expanded
  const groups = lp.groups;
  const pl = groups.flatMap((g, gi) => g.places.map((p) => ({ p, gi, words: linkedOf(p) })));
  if (groups.length < 1 || pl.length < 8) continue;
  // leave-one-out
  let ok = 0, decided = 0;
  for (let i = 0; i < pl.length; i++) {
    const sig: Sig = groups.map(() => new Map());
    const sizes = groups.map(() => 0);
    pl.forEach((x, j) => {
      if (j === i) return;
      sizes[x.gi]++;
      for (const t of x.words) sig[x.gi].set(t, (sig[x.gi].get(t) ?? 0) + 1);
    });
    const c = groups.length === 1 ? (pl[i].words.some((t) => sig[0].has(t)) ? 0 : null) : classify(pl[i].words, sig, sizes);
    if (c == null) continue;
    decided++;
    if (c === pl[i].gi) ok++;
  }
  const acc = decided ? ok / decided : 0;
  const cov = decided / pl.length;
  const trusted = acc >= 0.95 && cov >= 0.8;
  const r: (typeof report)[number] = { n: w.n, sampled: pl.length, acc: Math.round(acc * 100) / 100, cov: Math.round(cov * 100) / 100, trusted };
  report.push(r);
  if (!trusted || MODE !== 'apply') continue;

  // every place of the word in the Bavli, sorted the same way (only clear answers are kept)
  const sig: Sig = groups.map(() => new Map());
  const sizes = groups.map((g) => g.places.length);
  pl.forEach((x) => { for (const t of x.words) sig[x.gi].set(t, (sig[x.gi].get(t) ?? 0) + 1); });
  const term = w.he.replace(/[?!]/g, '').trim();
  const t = normWord(term);
  const have = new Set(pl.map((x) => x.p.ref));
  // every place, then taken in turn from each tractate (so a long list is spread over the Bavli)
  const per: { place: LexPlace; c: number }[][] = [];
  for (const tr of occ.tractates) {
    if (!tr.norm.includes(t)) continue;
    const hits: { place: LexPlace; c: number }[] = [];
    for (const sg of tr.segs) {
      if (have.has(sg.ref) || !sg.norm.includes(t)) continue;
      const m = findWord(sg.he, term);
      if (!m) continue;
      const place: LexPlace = { ref: sg.ref, he: sg.he, hlStart: m.start, hlEnd: m.end, enHtml: sg.enHtml };
      const c = groups.length === 1 ? (linkedOf(place).some((x) => sig[0].has(x)) ? 0 : null) : classify(linkedOf(place), sig, sizes);
      if (c != null) hits.push({ place, c });
    }
    if (hits.length) per.push(hits);
  }
  let added = 0;
  for (let k = 0; added < MAX && per.some((h) => k < h.length); k++) {
    for (const h of per) {
      if (added >= MAX || !h[k]) continue;
      groups[h[k].c].places.push(h[k].place);
      added++;
    }
  }
  r.added = added;
  const total = groups.reduce((s, g) => s + g.places.length, 0);
  fs.writeFileSync(file, JSON.stringify({ ...lp, groups, sampled: total, byAligner: added }));
  // the counts shown on the card ("Same meaning in N of M places", "N places ›")
  const ev = evidence.words[w.n];
  if (ev?.places) {
    const sum = (i: number) => ({ group: i, meaning: groups[i].meaning, count: groups[i].places.length, tractates: new Set(groups[i].places.map((p) => tractateOf(p.ref))).size });
    ev.places.sampled = total;
    if (ev.places.main) ev.places.main = sum(ev.places.main.group);
    for (const k of Object.keys(ev.places.alt)) ev.places.alt[k] = sum(ev.places.alt[k].group);
    ev.dist = groups.map((g) => ({ meaning: g.meaning, n: g.places.length, other: g.other })).sort((a, b) => b.n - a.n);
  }
}
if (MODE === 'apply') fs.writeFileSync(EVID, JSON.stringify(evidence));
const trusted = report.filter((r) => r.trusted);
const mean = (xs: number[]) => (xs.length ? Math.round((100 * xs.reduce((a, b) => a + b, 0)) / xs.length) : 0);
log(`words measured ${report.length} · trusted ${trusted.length} (≥95% right, ≥80% decided) · mean accuracy ${mean(report.map((r) => r.acc))}% · mean decided ${mean(report.map((r) => r.cov))}%`);
if (MODE === 'apply') log(`places added ${trusted.reduce((s, r) => s + (r.added ?? 0), 0)} to ${trusted.length} words`);
fs.writeFileSync(path.join(PRIVATE, 'results', 'places-free.json'), JSON.stringify({ updated: new Date().toISOString(), mode: MODE, report }, null, 1));
