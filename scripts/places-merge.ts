// Puts the full "All places" run (guemara-private results/places-all/<n>.json) into the app:
// public/data/lexicon-places/<n>.json gets every place sorted by meaning (the sampled places keep their sentence;
// the others hold only their reference and position, the app loads the sentence when one is opened), and
// lexicon-evidence.json gets the new counts ("Same meaning in N of M places", "N places ›", the distribution).
// Env: PRIVATE_DIR.
import fs from 'node:fs';
import path from 'node:path';
import type { LexEvidence, LexPlace, LexPlaces } from '../src/lib/lexicon';

const PRIVATE = process.env.PRIVATE_DIR || 'private';
const RES = path.join(PRIVATE, 'results', 'places-all');
const PLACES = path.join('public', 'data', 'lexicon-places');
const EVID = path.join('public', 'data', 'lexicon-evidence.json');
const tractateOf = (ref: string) => ref.replace(/ \d+[ab](:\d+)?$/, '');
type Run = { he: string; meanings: string[]; total: number; refs: [string, number, number, number][] };

const evidence = JSON.parse(fs.readFileSync(EVID, 'utf8')) as { words: Record<string, LexEvidence> };
let words = 0;
let places = 0;
for (const f of fs.readdirSync(RES).filter((x) => /^\d+\.json$/.test(x))) {
  const n = f.replace('.json', '');
  const run = JSON.parse(fs.readFileSync(path.join(RES, f), 'utf8')) as Run;
  const file = path.join(PLACES, `${n}.json`);
  if (!fs.existsSync(file)) continue;
  const old = JSON.parse(fs.readFileSync(file, 'utf8')) as LexPlaces & { byAligner?: number };
  const text = new Map<string, LexPlace>();
  old.groups.forEach((g) => g.places.forEach((p) => p.he && text.set(p.ref, p)));
  // meaning k of the run = the k-th group that is not "other"; the last meaning of the run = another meaning / word
  const realIdx = old.groups.map((g, i) => (g.other ? -1 : i)).filter((i) => i >= 0);
  const groups = old.groups.map((g) => ({ meaning: g.meaning, other: g.other, places: [] as LexPlace[] }));
  let rest = groups.findIndex((g) => g.other);
  if (rest < 0) {
    groups.push({ meaning: 'another meaning or another word', other: true, places: [] });
    rest = groups.length - 1;
  }
  for (const [ref, hlStart, hlEnd, k] of run.refs) {
    const gi = k < realIdx.length ? realIdx[k] : rest;
    groups[gi].places.push(text.get(ref) ?? { ref, hlStart, hlEnd });
  }
  const kept = groups.filter((g) => g.places.length || !g.other);
  const total = kept.reduce((s, g) => s + g.places.length, 0);
  fs.writeFileSync(file, JSON.stringify({ sampled: total, every: true, groups: kept }));
  // counts on the card
  const ev = evidence.words[n];
  if (ev?.places) {
    const idx = (m: string) => kept.findIndex((g) => g.meaning === m);
    const sum = (m: string) => {
      const i = idx(m);
      const g = kept[i];
      return { group: i, meaning: m, count: g?.places.length ?? 0, tractates: new Set((g?.places ?? []).map((p) => tractateOf(p.ref))).size };
    };
    ev.places.sampled = total;
    if (ev.places.main) ev.places.main = sum(ev.places.main.meaning);
    for (const k of Object.keys(ev.places.alt)) ev.places.alt[k] = sum(ev.places.alt[k].meaning);
    ev.dist = kept.map((g) => ({ meaning: g.meaning, n: g.places.length, other: g.other })).sort((a, b) => b.n - a.n);
  }
  words++;
  places += total;
}
fs.writeFileSync(EVID, JSON.stringify(evidence));
console.log(`${words} words · ${places} places in the lists`);
