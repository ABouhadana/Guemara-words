// Build Alef (Handoff step 1b, owner 17 Dec 2026): applies the "All places groups → card meanings" mapping
// (guemara-private results/group-map/<n>.json, made by group-map.ts + group-map-tie.ts) to the app data.
// Run AFTER places-update-merge.ts (which writes the update run's groups). For every Core word with a mapping:
//   public/data/lexicon-places/<n>.json — each group gets `to` ("main" | the alternate's text | "new" | "other" | "open")
//     and `use` (short name of the usage, for learners); the groups themselves (and every place) are unchanged;
//   lexicon-evidence.json — places.main = ALL the main meaning's groups together (`groups`: their indexes, `count`: their
//     places), places.alt[a] likewise for each alternate, places.newSenses = usages not on the card (possible alternates).
// A group label not found in the places file, or a file label with no mapping, is a problem (reported, nothing guessed).
// Env: PRIVATE_DIR. DRY=1 = report only. Report: PRIVATE_DIR/results/group-map/_apply-report.json
import fs from 'node:fs';
import path from 'node:path';

const PRIVATE = process.env.PRIVATE_DIR || 'private';
const DRY = process.env.DRY === '1';
const MAP = path.join(PRIVATE, 'results', 'group-map');
const PLACES = path.join('public', 'data', 'lexicon-places');
const EVID = path.join('public', 'data', 'lexicon-evidence.json');
type Read = { to: string; use: string } | null | undefined;
type MG = { usage: string; places: number; to: string | null; open?: boolean; readA?: Read; readB?: Read; readC?: Read };
type M = { n: number; he: string; main: string; alts: string[]; groups: MG[] };
type FG = { meaning: string; other?: boolean; places: { ref: string }[]; to?: string; use?: string };
type Sum = { group: number; meaning: string; count: number; tractates: number; groups?: number[] };
const tractateOf = (ref: string) => ref.replace(/ \d+[ab](:\d+)?$/, '');
const evidence = JSON.parse(fs.readFileSync(EVID, 'utf8')) as { words: Record<string, { places?: { sampled?: number; main?: Sum; alt?: Record<string, Sum>; newSenses?: { use: string; count: number; group: number }[] } }> };

const problems: string[] = [];
const report: unknown[] = [];
for (const f of fs.readdirSync(MAP).filter((x) => /^\d+\.json$/.test(x)).sort((a, b) => parseInt(a) - parseInt(b))) {
  const m = JSON.parse(fs.readFileSync(path.join(MAP, f), 'utf8')) as M;
  const n = String(m.n);
  const file = path.join(PLACES, `${n}.json`);
  if (!fs.existsSync(file)) { problems.push(`${n}: no places file`); continue; }
  const P = JSON.parse(fs.readFileSync(file, 'utf8')) as { sampled: number; every?: boolean; groups: FG[] };
  const byLabel = new Map(m.groups.map((g) => [g.usage, g]));
  const final = (g: MG): string => {
    if (g.to === 'OTHER' || g.to === 'EMPTY') return 'other';
    if (g.to == null) return 'open';
    if (g.to === 'M') return 'main';
    if (g.to === 'NEW') return 'new';
    const k = /^A(\d+)$/.exec(g.to);
    if (k && m.alts[+k[1] - 1]) return m.alts[+k[1] - 1];
    problems.push(`${n}: "${g.usage}" has an unknown assignment ${g.to}`);
    return 'open';
  };
  const useOf = (g: MG) => [g.readA, g.readB, g.readC].find((r) => r && r.to === g.to)?.use ?? g.usage;
  P.groups.forEach((g) => {
    if (g.other) { g.to = 'other'; return; }
    const x = byLabel.get(g.meaning);
    if (!x) { if (g.places.length) problems.push(`${n}: file group "${g.meaning}" (${g.places.length}) has no mapping`); return; }
    g.to = final(x);
    g.use = useOf(x);
  });
  for (const x of m.groups) if (x.places && !P.groups.some((g) => g.meaning === x.usage) && x.to !== 'OTHER' && x.to !== 'EMPTY') problems.push(`${n}: mapped group "${x.usage}" not in the places file`);
  const agg = (pred: (g: FG) => boolean, label: string): Sum | undefined => {
    const idx = P.groups.map((g, i) => (pred(g) ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) return undefined;
    const pl = idx.flatMap((i) => P.groups[i].places);
    const big = idx.reduce((a, b) => (P.groups[b].places.length > P.groups[a].places.length ? b : a));
    return { group: big, meaning: label, count: pl.length, tractates: new Set(pl.map((p) => tractateOf(p.ref))).size, groups: idx };
  };
  const ev = evidence.words[n];
  const main = agg((g) => g.to === 'main', m.main);
  const alt: Record<string, Sum> = {};
  for (const a of m.alts) { const s = agg((g) => g.to === a, a); if (s) alt[a] = s; }
  const newSenses = P.groups.map((g, i) => ({ g, i })).filter(({ g }) => g.to === 'new' && g.places.length).map(({ g, i }) => ({ use: g.use ?? g.meaning, count: g.places.length, group: i }));
  if (!main) problems.push(`${n}: main meaning "${m.main}" has no place`);
  if (ev) ev.places = { sampled: P.groups.reduce((s, g) => s + g.places.length, 0), ...(main ? { main } : {}), alt, ...(newSenses.length ? { newSenses } : {}) };
  if (!DRY) fs.writeFileSync(file, JSON.stringify(P));
  report.push({ n: m.n, he: m.he, main: main?.count ?? 0, mainGroups: main?.groups?.length ?? 0, alt: Object.fromEntries(Object.entries(alt).map(([k, v]) => [k, v.count])), newSenses: newSenses.length, open: P.groups.filter((g) => g.to === 'open').length, evidence: !!ev });
}
if (!DRY) fs.writeFileSync(EVID, JSON.stringify(evidence));
const out = { dry: DRY, words: report.length, problems, report };
fs.writeFileSync(path.join(MAP, '_apply-report.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ dry: DRY, words: report.length, problems: problems.length, firstProblems: problems.slice(0, 15) }));
