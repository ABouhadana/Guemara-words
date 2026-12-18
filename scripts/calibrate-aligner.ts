// Calibrates the aligner's ✓✓ rule on the owner's 940 hand-graded Beitzah 2a–14b cards (results/calibration.json):
// how often a ✓✓ card is in fact right, for several thresholds. Free (no AI). Local corpus: <PRIVATE>/corpus/bavli.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { normWord, stripHtml } from '../src/lib/hebrew';
import { buildAligner, wilsonLower } from './aligner';
import type { Occurrences, OccSeg } from './corpus';

const PRIVATE = process.env.PRIVATE_DIR || '../guemara-private';
const DIR = path.join(PRIVATE, 'corpus', 'bavli');
const flat = (t: unknown): string[] => (typeof t === 'string' ? [t] : Array.isArray(t) ? t.flatMap(flat) : []);
const dafOf = (i: number) => `${Math.floor(i / 2) + 1}${i % 2 ? 'b' : 'a'}`;
const read = (f: string) => JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString('utf8')) as { text: unknown[] };

const occ: Occurrences = { tractates: [] };
for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.he.json.gz'))) {
  const t = f.slice(0, -11);
  const H = read(path.join(DIR, f)).text;
  const E = read(path.join(DIR, `${t}.en.json.gz`)).text;
  const segs: OccSeg[] = [];
  for (let a = 0; a < H.length; a++) {
    const hs = flat(H[a]);
    const es = flat(E[a]);
    if (!hs.length || hs.length !== es.length) continue;
    hs.forEach((h, k) => {
      const he = stripHtml(h);
      segs.push({ ref: `${t} ${dafOf(a)}:${k + 1}`, he, enHtml: es[k], norm: ` ${normWord(he)} ` });
    });
  }
  occ.tractates.push({ name: t, norm: segs.map((s) => s.norm).join(''), segs });
}
const byRef = new Map(occ.tractates.flatMap((t) => t.segs).map((s) => [s.ref, s]));
const al = buildAligner(occ, console.log, { stem: process.env.ALIGNER_STEM === '1' });
const rows = (JSON.parse(fs.readFileSync(path.join(PRIVATE, 'results', 'calibration.json'), 'utf8')) as { rows: { ref: string; he: string; meaning: string; gold: string }[] }).rows;

type R = { gold: string; status: string; k: number; n: number; he: string; meaning: string; ref: string; freq: number | null; reasons: string[] };
const out: R[] = [];
let missing = 0;
for (const r of rows) {
  const s = byRef.get(r.ref);
  const start = s ? s.he.indexOf(r.he) : -1;
  if (!s || start < 0) {
    missing++;
    continue;
  }
  const c = al.confirm(s.he, start, start + r.he.length, s.enHtml, r.meaning, null);
  out.push({ gold: r.gold, status: c.status, k: Math.round(c.share * c.n), n: c.n, he: r.he, meaning: r.meaning, ref: r.ref, freq: c.freq, reasons: c.reasons });
}
console.log(`cards ${rows.length}, found in their sentence ${out.length}, not found ${missing}`);
const tally = (xs: R[]) => ({ n: xs.length, right: xs.filter((x) => x.gold === '✓').length, weak: xs.filter((x) => x.gold === '≈').length, wrong: xs.filter((x) => x.gold === '✗').length });
console.log('at the default 60%:', ['confirmed', 'disagree', 'unknown'].map((st) => [st, tally(out.filter((x) => x.status === st))]));
// other thresholds: recompute from k/n (the confirm rule's other conditions do not depend on the threshold)
for (const th of [0.4, 0.5, 0.6, 0.7, 0.8]) {
  const ok = out.filter((x) => x.status !== 'unknown' || x.n > 0).filter((x) => x.status === 'confirmed' && wilsonLower(x.k, x.n) >= th);
  const t = tally(ok);
  console.log(`threshold ${th}: ✓✓ ${t.n} cards, of which not right ${t.weak + t.wrong} (${((100 * (t.weak + t.wrong)) / Math.max(1, t.n)).toFixed(1)}%)`);
}
const bad = out.filter((x) => x.status === 'confirmed' && x.gold !== '✓');
console.log('✓✓ but graded ≈/✗:', bad.map((x) => `${x.ref} ${x.he} = "${x.meaning}" (${x.gold})`));
const caught = out.filter((x) => x.status === 'disagree');
console.log('disagree:', tally(caught), caught.filter((x) => x.gold !== '✓').map((x) => `${x.he} = "${x.meaning}"`).slice(0, 15));
fs.writeFileSync(process.env.OUT || path.join(PRIVATE, 'results', 'aligner-calibration.json'), JSON.stringify(out, null, 1));
