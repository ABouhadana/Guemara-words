// Build Alef (owner, 2026-12-17): puts the "All places" UPDATE run (guemara-private results/places-update/<n>.json,
// made by places-update.ts) into the app. Unlike places-merge.ts (13 Dec run), the update run has its own meaning list
// (new alternates, a changed main meaning) and words that had no places file at all, so groups are matched BY MEANING
// TEXT, never by position. For each word:
//   public/data/lexicon-places/<n>.json — every place sorted by meaning (places that had a sentence keep it; the others
//     hold reference + position, the app loads the sentence when opened); the "other" group keeps its old label;
//   lexicon-evidence.json — places.sampled, places.main, places.alt (old alternates + the run's new ones), dist.
// Places the model did not answer (refs missing from the run) are left out and counted in the report.
// Env: PRIVATE_DIR. DRY=1 = report only, nothing written. Report: PRIVATE_DIR/results/places-update/_merge-report.json
import fs from 'node:fs';
import path from 'node:path';
import type { LexEvidence, LexPlace, LexPlaces, PlacesSummary } from '../src/lib/lexicon';

const PRIVATE = process.env.PRIVATE_DIR || 'private';
const DRY = process.env.DRY === '1';
const RES = path.join(PRIVATE, 'results', 'places-update');
const PLACES = path.join('public', 'data', 'lexicon-places');
const EVID = path.join('public', 'data', 'lexicon-evidence.json');
const LEX = JSON.parse(fs.readFileSync(path.join('src', 'data', 'lexique-500.json'), 'utf8')) as { words: { n: number; en: string }[] };
const REV = JSON.parse(fs.readFileSync(path.join('public', 'data', 'lexicon-reviews.json'), 'utf8')) as {
  words: Record<string, { status: string; meaning?: string; extras?: { text: string }[] }>;
};
const SRC = JSON.parse(fs.readFileSync(path.join('public', 'data', 'lexicon-sources.json'), 'utf8')) as {
  words: Record<string, { other?: { text: string; ref?: string }[] }>;
};
const tractateOf = (ref: string) => ref.replace(/ \d+[ab](:\d+)?$/, '');
const norm = (s: string) => s.toLowerCase().trim();
type Run = { he: string; meanings: string[]; total: number; refs: [string, number, number, number][]; why: string };

const evidence = JSON.parse(fs.readFileSync(EVID, 'utf8')) as { words: Record<string, LexEvidence> };
// Core words removed by the owner: their results stay on file but never go into the app.
//   237 מִדְּ (17 Dec 2026): a prefix has no place on a card (the word is Core 238 מִדְּקָתָנֵי).
const REMOVED = new Set(['237']);
const report: Record<string, unknown>[] = [];
const problems: string[] = [];
for (const f of fs.readdirSync(RES).filter((x) => /^\d+\.json$/.test(x)).sort((a, b) => parseInt(a) - parseInt(b))) {
  const n = f.replace('.json', '');
  if (REMOVED.has(n)) continue;
  const run = JSON.parse(fs.readFileSync(path.join(RES, f), 'utf8')) as Run;
  const file = path.join(PLACES, `${n}.json`);
  const old = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as LexPlaces) : null;
  const ev = evidence.words[n];

  // sentence text already known (old file, card's main passage)
  const text = new Map<string, LexPlace>();
  old?.groups.forEach((g) => g.places.forEach((p) => p.he && text.set(p.ref, p)));
  if (ev?.main?.he) text.set(ev.main.ref, ev.main as LexPlace);

  // groups = the run's meanings, in the run's order; last = "other" (old label kept)
  const real = run.meanings.slice(0, -1);
  const otherLabel = old?.groups.find((g) => g.other)?.meaning ?? run.meanings[run.meanings.length - 1];
  if (new Set(real.map(norm)).size !== real.length) problems.push(`${n}: duplicate meaning in run`);
  const groups = [...real.map((m) => ({ meaning: m, other: false, places: [] as LexPlace[] })), { meaning: otherLabel, other: true, places: [] as LexPlace[] }];
  const seen = new Set<string>();
  for (const [ref, hlStart, hlEnd, k] of run.refs) {
    if (seen.has(ref)) { problems.push(`${n}: ${ref} twice`); continue; }
    seen.add(ref);
    if (!(k >= 0 && k < groups.length)) { problems.push(`${n}: ${ref} meaning index ${k} out of range`); continue; }
    const t = text.get(ref);
    groups[k].places.push(t && t.hlStart === hlStart && t.hlEnd === hlEnd ? t : { ref, hlStart, hlEnd });
  }
  const kept = groups.filter((g) => g.places.length || !g.other);
  const total = kept.reduce((s, g) => s + g.places.length, 0);

  // which group is main: the reviewed meaning when it changed; otherwise the group the card's main passage was
  // linked to before (its group name, not the Lexique text, which may differ); a word with no old link: the Lexique's
  const lex = LEX.words.find((w) => String(w.n) === n);
  const d = REV.words[n];
  const idx = (m: string) => kept.findIndex((g) => !g.other && norm(g.meaning) === norm(m));
  const sum = (i: number): PlacesSummary => ({ group: i, meaning: kept[i].meaning, count: kept[i].places.length, tractates: new Set(kept[i].places.map((p) => tractateOf(p.ref))).size });
  const changed = d?.status === 'changed' && d.meaning ? d.meaning : '';
  // a word re-sorted under the Gemara's spelling (why "spelling …") with the Lexique meaning put first (MAIN_FIRST): that is its main
  const lexFirst = run.why.startsWith('spelling') && !!lex && norm(real[0] ?? '') === norm(lex.en) ? lex.en : '';
  const mainText = changed || lexFirst || ev?.places?.main?.meaning || lex?.en || '';
  const mi = idx(mainText);
  if (mi < 0) problems.push(`${n}: main meaning "${mainText}" not among the run's meanings`);

  const altTexts = [...new Set([...Object.keys(ev?.places?.alt ?? {}), ...(d?.extras ?? []).map((x) => x.text), ...(SRC.words[n]?.other ?? []).filter((o) => o.ref).map((o) => o.text)])];
  const alt: Record<string, PlacesSummary> = {};
  const altMissing: string[] = [];
  for (const a of altTexts) {
    // an alternate linked before keeps its link through its old group's name; a new one is found by its own text
    const was = ev?.places?.alt?.[a]?.meaning;
    const i = was && idx(was) >= 0 ? idx(was) : idx(a);
    if (i >= 0 && i !== mi) alt[a] = sum(i);
    else if (i < 0) altMissing.push(a);
  }
  if (ev) {
    ev.places = { sampled: total, ...(mi >= 0 ? { main: sum(mi) } : {}), alt };
    ev.dist = kept.map((g) => ({ meaning: g.meaning, n: g.places.length, other: g.other })).sort((a, b) => b.n - a.n);
  }
  if (!DRY) fs.writeFileSync(file, JSON.stringify({ sampled: total, every: true, groups: kept }));
  report.push({
    n: +n, he: run.he, why: run.why, total: run.total, placed: total, unanswered: run.total - seen.size,
    hadFile: !!old, oldPlaced: old ? old.groups.reduce((s, g) => s + g.places.length, 0) : 0, evidence: !!ev,
    main: mi >= 0 ? `${kept[mi].meaning} (${kept[mi].places.length})` : null, alt: Object.fromEntries(Object.entries(alt).map(([k, v]) => [k, v.count])),
    altNotSorted: altMissing, other: kept.find((g) => g.other)?.places.length ?? 0,
  });
}
if (!DRY) fs.writeFileSync(EVID, JSON.stringify(evidence));
const sumOf = (k: string) => report.reduce((s, r) => s + (r[k] as number), 0);
const out = { dry: DRY, words: report.length, placed: sumOf('placed'), unanswered: sumOf('unanswered'), noEvidence: report.filter((r) => !r.evidence).map((r) => r.n), problems, report };
fs.writeFileSync(path.join(RES, '_merge-report.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify({ ...out, report: undefined }));
