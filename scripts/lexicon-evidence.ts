// Lexique 500: what each source says at the card's passage, for the badge panels of the verification screen, and the
// places where each meaning occurs, for its "All places" list (owner's approved mockups, 2026-12-11).
// No AI and no cost: everything comes from the last run of scripts/lexicon-sources.ts (its materials, and its Claude
// and Sefaria answers kept in the private cache).
//
// Output (public, as decided by the owner):
//   public/data/lexicon-evidence.json   per word: the judged passage, each source's quote (evidence) for its badge,
//                                       Steinsaltz HE pair, ArtScroll quote, Jastrow entry and citations, Frank entry
//                                       (+ picture from scripts/frank_crops.py), the aligner's linked words, and how
//                                       many sampled places have each meaning
//   public/data/lexicon-places/<n>.json per word: the sampled places, grouped by meaning (loaded on "All places")
//
// Run: PRIVATE_DIR=../guemara-private npx tsx scripts/lexicon-evidence.ts  (after frank_crops.py)
// WORDLIST=additions (scripts/wordlist.ts): the same for the proposed additions, read from and written to
//   PRIVATE_DIR/results/additions only (lexicon-evidence.json, lexicon-places/): nothing goes to public/data.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import LEX from '../src/data/lexique-500.json';
import { normWord, stripHtml } from '../src/lib/hebrew';
import { boldRuns, markOccurrence, richText, shortPhrase } from '../src/lib/shared';
import type { ArtCrop, FrankCrop, LexEvidence, LexPlace, LexPlaces, LexSources, SourceName } from '../src/lib/lexicon';
import { buildAligner } from './aligner';
import type { Occurrences, OccSeg } from './corpus';
import { cacheGet, PRIVATE } from './v4';
import { additionWords, ADDITIONS, resultsDir } from './wordlist';

const RES = resultsDir(PRIVATE); // PRIVATE_DIR/results (Core) or PRIVATE_DIR/results/additions
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const OUT = ADDITIONS ? path.join(RES, 'lexicon-evidence.json') : path.join('public', 'data', 'lexicon-evidence.json');
const PLACES = ADDITIONS ? path.join(RES, 'lexicon-places') : path.join('public', 'data', 'lexicon-places');
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const readJ = <T,>(f: string): T => JSON.parse(fs.readFileSync(f, 'utf8')) as T;

type Word = { n: number | string; he: string; en: string; search?: string };
type N = Word['n'];
type Ctx = { ref: string; he: string; hlStart: number; hlEnd: number; enHtml: string; gloss?: string | null; share?: number; meaning?: string };
type Claim = { source: SourceName; evidence: string };
type Answer = { n: N; agree?: Claim[]; same?: { text: string; sources?: Claim[] }[]; other?: { text: string; ref?: string | null; sources?: Claim[] }[] };
type Mat = {
  main_passage: { ref: string; steinsaltz_hebrew: { pair: { aramaic: string; hebrew: string | null } | null; explanation: string } | null; artscroll: { meaning: string; quote: string } | null };
  jastrow: { headword: string; senses: { n: number; text: string }[]; sense_matched: number } | null;
  frank: { page: number; headword: string; link: string; grammar: string | null; senses: { n: number; en: string; he?: string | null }[]; sense_matched: number | null }[] | null;
};

// ---------- the same text helpers as scripts/lexicon-sources.ts (prompts must match the cache exactly) ----------
const phrase = (c: Ctx) => {
  const p = shortPhrase(c.he, c.hlStart, c.hlEnd, 6, 18);
  return markOccurrence(c.he.slice(p.start, p.end), c.hlStart - p.start, c.hlEnd - p.start);
};
const boldText = (html: string) => {
  const ch = richText(html);
  return boldRuns(ch).map((r) => ch.slice(r.start, r.end).map((c) => c.c).join('')).join(' | ');
};
const flat = (s: string) =>
  stripHtml(s || '').normalize('NFC').replace(/[֑-ׇ]/g, '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[^\p{L}\p{N}'"]+/gu, ' ').toLowerCase().trim();
const unq = (s: string) => flat(s).replace(/"/g, ' ').replace(/\s+/g, ' ').trim();
const quoted = (q: string, material: string) => unq(q).length >= 2 && unq(material).includes(unq(q));
const amudOf = (ref: string) => {
  const m = ref.match(/^(.*) (\d+)([ab])(?::\d+)?$/);
  return m ? { tractate: m[1], daf: `${m[2]}${m[3]}` } : null;
};
const tractateOf = (ref: string) => amudOf(ref)?.tractate ?? ref;

/** the meanings of the sampled places, as sorted by the last run (from the cache: no new call) */
function groupsOf(w: Word, cs: Ctx[]): { meaning: string; ids: number[] }[] | null {
  if (cs.length < 2) return null;
  const items = cs.map((c, i) => ({ id: i + 1, aramaic: phrase(c), english_bold: boldText(c.enHtml).slice(0, 300), aligner_hint: c.gloss ?? null }));
  const prompt = `Below are places in the Talmud where the expression ${w.he} appears (marked ⟦ ⟧), each with the literal (bold) part of the Koren-Steinsaltz English, and a statistical hint (the English word most linked to it there; often wrong for small words).
Group the places by the meaning the marked words have there (a distinct sense, not a wording variant; places where the marked letters are another word go in their own group "other word"). Give each group a short English meaning (max 6 words, the marked words only).
Reply only with JSON: [{"meaning": "...", "ids": [1, 4, 7]}]

${JSON.stringify(items, null, 1)}`;
  const hit = cacheGet<{ text: string }>('claude', `${MODEL}|${cs.length > 30 ? 4000 : 1500}|${prompt}`);
  if (!hit) return null;
  const m = hit.text.match(/\[[\s\S]*\]/);
  try {
    const seen = new Set<number>();
    return (JSON.parse(m?.[0] ?? '[]') as { meaning: string; ids: number[] }[])
      .filter((g) => g.meaning && Array.isArray(g.ids))
      .map((g) => ({ meaning: g.meaning, ids: g.ids.filter((i) => cs[i - 1] && !seen.has(i) && seen.add(i)) }))
      .filter((g) => g.ids.length);
  } catch {
    return null;
  }
}

/** every answer of the comparison step kept in the cache, by word (several runs: the one matching the published result is used) */
function compareAnswers(): Map<N, Answer[]> {
  const out = new Map<N, Answer[]>();
  // Core answers have a number n, additions answers an id "add:w001": the two lists never mix
  const mine = (n: unknown) => (ADDITIONS ? typeof n === 'string' && n.startsWith('add:') : typeof n === 'number');
  const root = path.join(PRIVATE, 'cache', 'claude');
  for (const d of fs.readdirSync(root))
    for (const f of fs.readdirSync(path.join(root, d))) {
      let t = '';
      try {
        t = (readJ<{ text: string }>(path.join(root, d, f))).text;
      } catch {
        continue;
      }
      if (!t.includes('"agree"') || !t.includes('"evidence"')) continue;
      const m = t.match(/\[[\s\S]*\]/);
      try {
        for (const r of JSON.parse(m?.[0] ?? '[]') as Answer[]) if (r && mine(r.n) && r.agree) out.set(r.n, [...(out.get(r.n) ?? []), r]);
      } catch {
        /* not a comparison answer */
      }
    }
  return out;
}

function main() {
  const words: Word[] = ADDITIONS ? additionWords(PRIVATE) : (LEX as { words: (Word & { [k: string]: unknown })[] }).words;
  const sources = readJ<{ words: Record<string, LexSources> }>(ADDITIONS ? path.join(RES, 'lexicon-sources.json') : path.join('public', 'data', 'lexicon-sources.json')).words;
  const mats = readJ<Record<string, Mat>>(path.join(RES, 'lexicon-materials.json'));
  const contexts = readJ<Record<string, Ctx[]>>(path.join(RES, 'lexicon-contexts.json'));
  const cands = readJ<Record<string, Ctx[]>>(path.join(RES, 'lexicon-candidates.json'));
  const cropsFile = path.join('public', 'data', 'crops', 'frank.json');
  const crops = fs.existsSync(cropsFile) ? readJ<Record<string, FrankCrop>>(cropsFile) : {};
  // each "SEE:" button carries its target's picture (one level: the target's own references are left out)
  for (const c of Object.values(crops))
    c.see = (c.see ?? []).map((x) => {
      const t = x.key ? crops[x.key] : undefined;
      return t ? { ...x, crop: { file: t.file, w: t.w, h: t.h, pages: t.pages } } : x;
    });
  const artFile = path.join('public', 'data', 'crops', 'artscroll.json'); // pictures of the ArtScroll passage, by card number
  const artCrops = fs.existsSync(artFile) ? readJ<Record<string, ArtCrop>>(artFile) : {};
  const answers = compareAnswers();
  log(`comparison answers in the cache: ${[...answers.values()].reduce((s, a) => s + a.length, 0)} for ${answers.size} words`);

  // corpus + aligner (the same as the run)
  const DIR = path.join(PRIVATE, 'corpus', 'bavli');
  const fl = (t: unknown): string[] => (typeof t === 'string' ? [t] : Array.isArray(t) ? t.flatMap(fl) : []);
  const occ: Occurrences = { tractates: [] };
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
    occ.tractates.push({ name: t, norm: '', segs });
  }
  const al = buildAligner(occ, log);

  const out: Record<string, LexEvidence> = {};
  const report = { words: 0, noAnswer: [] as N[], evidence: 0, unchecked: 0, places: 0, noGroups: [] as N[] };
  fs.mkdirSync(PLACES, { recursive: true });
  for (const w of words) {
    const src = sources[w.n];
    const mat = mats[w.n];
    const cs = contexts[w.n] ?? [];
    const c0 = cs[0];
    if (!src || !mat || !c0) continue;
    report.words++;
    const ev: LexEvidence = { main: { ref: c0.ref, he: c0.he, hlStart: c0.hlStart, hlEnd: c0.hlEnd, enHtml: c0.enHtml }, agree: {}, same: {} };

    // material of each source at the judged passage
    const stz = mat.main_passage.steinsaltz_hebrew;
    if (stz) ev.stz = { pair: stz.pair, explanation: stz.explanation };
    if (mat.main_passage.artscroll) ev.art = { ref: c0.ref, ...mat.main_passage.artscroll, ...(artCrops[String(w.n)] ? { crop: artCrops[String(w.n)] } : {}) };
    if (mat.jastrow) {
      // its citations, from the Sefaria answer the run used
      type Raw = { headword?: string; parent_lexicon?: string; content?: unknown };
      const term = (w.search ?? w.he).replace(/[?!]/g, '').trim(); // the form lexicon-sources.ts looked up
      const list = [term, ...(term.includes(' ') ? term.split(' ') : [])].flatMap((t) => cacheGet<Raw[]>('sefaria', `/api/words/${encodeURIComponent(t.replace(/[?!.,:;]/g, ''))}?lookup_ref=${encodeURIComponent(c0.ref)}`) ?? []);
      const raw = (Array.isArray(list) ? list : []).find((e) => e.headword === mat.jastrow!.headword && (e.parent_lexicon ?? '').includes('Jastrow'));
      const cites: string[][] = [];
      const walk = (x: unknown) => {
        if (Array.isArray(x)) x.forEach(walk);
        else if (x && typeof x === 'object') {
          const o = x as Record<string, unknown>;
          if (typeof o.definition === 'string') cites.push([...o.definition.matchAll(/data-ref="([^"]+)"/g)].map((m) => m[1]).filter((r) => !r.startsWith('Jastrow')));
          for (const [k, v] of Object.entries(o)) if (k !== 'definition') walk(v);
        }
      };
      if (raw) walk(raw.content);
      const am = amudOf(c0.ref);
      const sense = mat.jastrow.sense_matched || 0;
      const sc = sense ? cites[sense - 1] ?? [] : [];
      ev.jas = {
        headword: mat.jastrow.headword,
        senses: mat.jastrow.senses.map((s, i) => ({ n: s.n, text: s.text, cites: (cites[i] ?? []).slice(0, 8) })),
        sense,
        citesHere: !!am && sc.some((r) => amudOf(r)?.tractate === am.tractate && amudOf(r)?.daf === am.daf),
      };
    }
    if (mat.frank?.length)
      ev.frank = mat.frank.map((f) => ({ page: f.page, head: f.headword, grammar: f.grammar, senses: f.senses, sense: f.sense_matched, ...(crops[`${f.page}|${f.headword}`] ? { crop: crops[`${f.page}|${f.headword}`] } : {}) }));

    // the comparison answer that gave the published badges: its quotes are the evidence of each badge
    const mat2: Record<string, string> = {
      Sefaria: cs.map((c) => c.enHtml).join(' | '),
      'Steinsaltz HE': stz ? `${stz.pair?.aramaic ?? ''} ${stz.pair?.hebrew ?? ''} ${stz.explanation}` : '',
      ArtScroll: mat.main_passage.artscroll ? `${mat.main_passage.artscroll.quote} ${mat.main_passage.artscroll.meaning}` : '',
      Jastrow: mat.jastrow ? JSON.stringify(mat.jastrow) : '',
      Frank: mat.frank ? JSON.stringify(mat.frank) : '',
    };
    const want = new Set(src.agree);
    const sameT = new Set(src.same.map((p) => p.text));
    const score = (a: Answer) =>
      (a.agree ?? []).filter((c) => want.has(c.source)).length * 2 - (a.agree ?? []).filter((c) => !want.has(c.source)).length + (a.same ?? []).filter((p) => sameT.has((p.text ?? '').trim())).length;
    const cand = answers.get(w.n) ?? [];
    const best = cand.reduce<Answer | null>((b, a) => (!b || score(a) >= score(b) ? a : b), null);
    if (!best) report.noAnswer.push(w.n);
    const keep = (c: Claim) => !!c?.evidence && !!mat2[c.source] && (c.source === 'ArtScroll' || quoted(c.evidence, mat2[c.source]));
    for (const c of best?.agree ?? []) if (want.has(c.source) && keep(c) && !ev.agree[c.source]) { ev.agree[c.source] = c.evidence; report.evidence++; }
    for (const s of src.agree) if (!ev.agree[s]) report.unchecked++;
    for (const p of best?.same ?? []) {
      const t = (p.text ?? '').trim();
      if (!sameT.has(t)) continue;
      for (const c of p.sources ?? []) if (keep(c)) (ev.same[t] ??= {})[c.source] = c.evidence;
    }

    // the aligner at the judged passage
    const conf = al.confirm(c0.he, c0.hlStart, c0.hlEnd, c0.enHtml, w.en.replace(/[?!]/g, ''), null);
    ev.aligner = { words: al.linked(c0.he, c0.hlStart, c0.hlEnd, c0.enHtml).slice(0, 4), status: conf.status, n: conf.n, lower: Math.round(conf.lower * 100) / 100, reasons: conf.reasons };

    // places by meaning: the sampled places, sorted by meaning in the last run
    const pool = cands[w.n] ?? [];
    const groups = groupsOf(w, pool);
    if (!groups) report.noGroups.push(w.n);
    else {
      const sampled = groups.reduce((s, g) => s + g.ids.length, 0);
      const places: LexPlaces = {
        sampled,
        groups: groups.map((g) => ({
          meaning: g.meaning,
          other: /other word/i.test(g.meaning),
          places: g.ids.map((i) => { const c = pool[i - 1]; return { ref: c.ref, he: c.he, hlStart: c.hlStart, hlEnd: c.hlEnd, enHtml: c.enHtml } as LexPlace; }),
        })),
      };
      // the card's main passage belongs to the group of its meaning (it may not be among the sampled places)
      const gi = (meaning?: string, ref?: string) =>
        places.groups.findIndex((g) => (!!ref && g.places.some((p) => p.ref === ref)) || (!!meaning && g.meaning === meaning));
      const mi = gi(c0.meaning, c0.ref);
      if (mi >= 0 && !places.groups[mi].places.some((p) => p.ref === c0.ref)) places.groups[mi].places.unshift(ev.main);
      const summary = (i: number) => ({ group: i, meaning: places.groups[i].meaning, count: places.groups[i].places.length, tractates: new Set(places.groups[i].places.map((p) => tractateOf(p.ref))).size });
      ev.places = { sampled, ...(mi >= 0 ? { main: summary(mi) } : {}), alt: {} };
      for (const p of src.other) {
        if (!p.ref) continue;
        const c = cs.find((x) => x.ref === p.ref);
        const i = gi(c?.meaning, p.ref);
        if (i >= 0 && i !== mi) ev.places.alt[p.text] = summary(i);
      }
      ev.dist = places.groups.map((g) => ({ meaning: g.meaning, n: g.places.length, other: g.other })).sort((a, b) => b.n - a.n);
      fs.writeFileSync(path.join(PLACES, `${w.n}.json`), JSON.stringify(places));
      report.places++;
    }
    out[w.n] = ev;
  }
  fs.writeFileSync(OUT, JSON.stringify({ updated: new Date().toISOString(), words: out }));
  log(
    `${report.words} words · evidence quotes ${report.evidence} (badges without a kept quote: ${report.unchecked}) · no comparison answer: ${report.noAnswer.length} · places lists ${report.places} (no meaning sort: ${report.noGroups.length}) · ${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB`,
  );
}

main();
