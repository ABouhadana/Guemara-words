// Lexique 500: for every word of the list, places in the Bavli where it appears (Aramaic and Sefaria's English),
// how often it appears, and whether Sefaria vocalizes it the same way. No AI, no cost.
//
// Run: BAVLI_DIR=<folder with the export files> npx tsx scripts/lexicon.ts
//   The folder holds, for each tractate, "<Tractate>.he.json.gz" (William Davidson Edition - Vocalized Aramaic)
//   and "<Tractate>.en.json.gz" (William Davidson Edition - English), as saved once in the private repository
//   (corpus/bavli). Output: public/data/lexicon.json.
// WORDLIST=additions (scripts/wordlist.ts): the proposed additions instead, searched in their Bavli form; output in the
//   private repo only (PRIVATE_DIR/results/additions/lexicon-info.json = their "lexicon.json", and their candidates).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { normalize, normWord, stripHtml } from '../src/lib/hebrew';
import LEX from '../src/data/lexique-500.json';
import { buildAligner } from './aligner';
import type { Occurrences } from './corpus';
import { additionWords, ADDITIONS, inName, resultsDir, selectRange } from './wordlist';

type Word = { n: number | string; he: string; en: string; fr: string; search?: string };
// gloss: the English word Sefaria's bold uses for the word here (statistical aligner); share: how often the word is
// translated so in the Bavli (sentences looked at). One context per meaning, the most frequent meanings first.
export type LexContext = { ref: string; he: string; hlStart: number; hlEnd: number; enHtml: string; gloss?: string | null; share?: number };
export type LexInfo = {
  count: number; // places in the Bavli (with a ו/ד prefix too)
  tractates: number;
  vowels: 'same' | 'differs' | 'unknown'; // does Sefaria vocalize it exactly as the list?
  sefariaForm?: string; // Sefaria's most frequent vocalization, when it differs
  contexts: LexContext[];
};

const DIR = process.env.BAVLI_DIR || '../guemara-private/corpus/bavli';
// amudim read from the owner's ArtScroll recordings: a place there comes first, so that every source (ArtScroll
// included) can speak about the SAME passage as the card
const ART_DIR = process.env.ART_DIR || '../guemara-private/artscroll';
const ART = new Set<string>();
for (const t of fs.existsSync(ART_DIR) ? fs.readdirSync(ART_DIR) : [])
  for (const f of fs.readdirSync(path.join(ART_DIR, t))) if (/^\d+[ab]\.json$/.test(f)) ART.add(`${t.replace(/_/g, ' ')} ${f.slice(0, -5)}`);
const inArt = (ref: string) => ART.has(ref.split(':')[0]);
const PRIV = process.env.PRIVATE_DIR || '../guemara-private';
// the additions never touch the app's data: their "lexicon.json" stays in the private repo
const OUT = ADDITIONS ? path.join(resultsDir(PRIV), 'lexicon-info.json') : path.join('public', 'data', 'lexicon.json');
// LEX_CANDIDATES_ONLY=3,137,…: only redo the candidate places of these words (both spellings, with and without
// ו/י; up to 80 places, those with the Lexique's vowels first); lexicon.json is left as it is
const CARD_PLACES: Record<string, [string, number][]> = (() => {
  const f = path.join(resultsDir(PRIV), 'card-places.json');
  return ADDITIONS && fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
})();
const CAND_ONLY = new Set<number | string>((process.env.LEX_CANDIDATES_ONLY || '').split(',').filter(Boolean).map((x) => (ADDITIONS ? (x.startsWith('add:') ? x : `add:${x}`) : Number(x))));
/** vowels compared without the ו/י that only mark a vowel (מֻקְצֶה = מוּקְצֶה, הֶקֵּשׁ = הֶיקֵּשׁ) */
const plene = (s: string) =>
  vowelForm(s)
    .replace(/וּ/g, 'ֻ')
    .replace(/וֹ/g, 'ֹ')
    .replace(/([ִֵֶ])י(?![ְ-ּ])/g, '$1')
    .replace(/[וי](?![ְ-ּ])/g, '');

const MAX_LEN = 420; // prefer short segments: they fit on a phone

const flatten = (x: unknown, out: string[] = []): string[] => {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) for (const y of x) flatten(y, out);
  return out;
};
const dafOf = (i: number) => `${Math.floor(i / 2) + 1}${i % 2 ? 'b' : 'a'}`;
const read = (f: string) => JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString('utf8')) as { text?: unknown[] };

/** Letters, vowel points, dagesh and shin/sin dots only (no cantillation, meteg or punctuation), NFC. */
const vowelForm = (s: string) =>
  s
    .normalize('NFC')
    .replace(/[^ְ-ׇּׁׂא-ת ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

type Seg = { ref: string; tractate: string; he: string; enHtml: string; norm: string };

function loadSegs(): Seg[] {
  const segs: Seg[] = [];
  const titles = fs
    .readdirSync(DIR)
    .filter((f) => f.endsWith('.he.json.gz'))
    .map((f) => f.slice(0, -'.he.json.gz'.length))
    .sort();
  for (const t of titles) {
    const enFile = path.join(DIR, `${t}.en.json.gz`);
    if (!fs.existsSync(enFile)) continue;
    const H = read(path.join(DIR, `${t}.he.json.gz`)).text ?? [];
    const E = read(enFile).text ?? [];
    for (let a = 0; a < H.length; a++) {
      const hs = flatten(H[a]);
      const es = flatten(E[a]);
      if (!hs.length || hs.length !== es.length) continue; // Aramaic and English must line up segment by segment
      hs.forEach((h, k) => {
        const he = stripHtml(h);
        segs.push({ ref: `${t} ${dafOf(a)}:${k + 1}`, tractate: t, he, enHtml: es[k], norm: ` ${normWord(he)} ` });
      });
    }
  }
  return segs;
}

function main() {
  // additions with LEX_WORDS (17 Dec): only the selected words are redone; every other addition keeps its passages and
  // candidates exactly as they were (a new ArtScroll tractate must not silently move their card passages)
  const PART = ADDITIONS ? (process.env.LEX_WORDS || '').trim() : '';
  const words: Word[] = ADDITIONS ? (PART ? selectRange(additionWords(PRIV), PART) : additionWords(PRIV)) : (LEX as { words: Word[] }).words;
  const segs = loadSegs();
  console.log(`${segs.length.toLocaleString()} segments`);
  const occ: Occurrences = { tractates: [{ name: 'all', norm: '', segs }] };
  const al = buildAligner(occ, console.log);
  const out: Record<string, LexInfo> = {};
  const candidates: Record<string, LexContext[]> = {};
  for (const w of words) {
    if (CAND_ONLY.size && !CAND_ONLY.has(w.n)) continue;
    // the form searched: the listed form (Core), or for an addition its form as found in the Bavli (bavli_form)
    const term = (w.search ?? w.he).replace(/[?!]/g, '').trim();
    const listed = vowelForm(w.he.replace(/[?!]/g, '').trim()); // = vowelForm(term) for the Core
    const tokens = normWord(term).split(' ').filter(Boolean);
    const glued = tokens.length > 1 && tokens[tokens.length - 1].length === 1;
    // Spelling may differ from Sefaria's (with or without ו/י, final ם/ן): in a word of 3 letters or more (ו/י not
    // counted), every ו/י is optional and one may be added between letters. Shorter words must match exactly.
    const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const isLoose = (t: string) => t.replace(/[וי]/g, '').length >= 3; // 3+ letters left (test 18 Dec: shorter words matched other words)
    const loose = tokens.some(isLoose);
    const tokRe = (t: string) => {
      if (!isLoose(t)) return esc(t);
      const core = [...t.replace(/[וי]/g, '')].map((c, i, a) => (i === a.length - 1 && (c === 'מ' || c === 'נ') ? '[מנ]' : c));
      return `[וי]*${core.join('[וי]*')}[וי]*`; // owner rule 17 Dec: every combination with/without yud and vav
    };
    const body = tokens.map((t, i) => (glued && i === tokens.length - 1 ? esc(t) : tokRe(t))).join(' ');
    const pre = loose ? '([ודהבלכמש]{0,2})' : '([וד]{0,2})';
    const looseRe = new RegExp(`(?:^| )${pre}(${body})${glued ? '(?=[^ ])' : '(?= |$)'}`);
    const exactRe = new RegExp(`(?:^| )([וד]{0,2})(${tokens.map(esc).join(' ')})${glued ? '(?=[^ ])' : '(?= |$)'}`);
    const target = vowelForm(term);
    const targetCons = normWord(term);
    type Hit = { s: Seg; start: number; end: number; same: boolean; exactCons: boolean };
    const scan = (re: RegExp) => {
      const hits: Hit[] = [];
      const forms = new Map<string, number>();
      const tractates = new Set<string>();
      for (const s of segs) {
        if (!re.test(s.norm)) continue;
        const n = normalize(s.he);
        const m = re.exec(n.text);
        if (!m) continue;
        const startNorm = m.index + (m[0].length - m[2].length);
        const endNorm = startNorm + m[2].length;
        const start = n.map[startNorm];
        let end = n.map[endNorm - 1] + 1;
        while (end < s.he.length && /[\u0591-\u05C7]/.test(s.he[end])) end++;
        tractates.add(s.tractate);
        const found = s.he.slice(start, end);
        const form = vowelForm(found);
        forms.set(form, (forms.get(form) ?? 0) + 1);
        hits.push({ s, start, end, same: form === target, exactCons: normWord(found) === targetCons });
      }
      return { hits, forms, tractates };
    };
    // the exact spelling first; another spelling only when Sefaria never writes it so
    let r = scan(exactRe);
    if (CAND_ONLY.size && loose) {
      // both spellings, every place once
      const l = scan(looseRe);
      const seen = new Set(r.hits.map((h) => `${h.s.ref}|${h.start}`));
      r = { ...r, hits: [...r.hits, ...l.hits.filter((h) => !seen.has(`${h.s.ref}|${h.start}`))] };
    } else if (!r.hits.length && loose) r = scan(looseRe);
    const { hits, forms, tractates } = r;
    // contexts: exact vocalization first, short segments first, spread over the tractates (one per tractate in turn)
    // a sentence that reads well on a phone: not too long (Aramaic and English), not a fragment
    const size = (h: Hit) => Math.abs(h.s.he.length + h.s.enHtml.replace(/<[^>]+>/g, '').length / 2 - 220);
    const pool = [...hits].sort((a, b) => Number(b.same) - Number(a.same) || Number(b.exactCons) - Number(a.exactCons) || Number(inArt(b.s.ref)) - Number(inArt(a.s.ref)) || Number(a.s.he.length > MAX_LEN) - Number(b.s.he.length > MAX_LEN) || size(a) - size(b));
    // candidates for the sentence per meaning (sorted by meaning later, by a model, in the lexicon stage): up to 30
    // places spread over the tractates, with the aligner's English word for each as a hint
    const glossOf = (h: Hit) => al.rendering(h.s.he, h.start, h.end, h.s.enHtml);
    const cands: Hit[] = [];
    const perTr = new Map<string, number>();
    const MAX_C = CAND_ONLY.size ? 80 : 30;
    const want = plene(term);
    const pool2 = CAND_ONLY.size ? [...pool].sort((a, b) => Number(plene(b.s.he.slice(b.start, b.end)) === want) - Number(plene(a.s.he.slice(a.start, a.end)) === want)) : pool;
    for (const round of CAND_ONLY.size ? [1, 2, 3, 4, 5, 6, 8, 10] : [1, 2, 3])
      for (const h of pool2) {
        if (cands.length >= MAX_C) break;
        if (cands.includes(h) || (perTr.get(h.s.tractate) ?? 0) >= round) continue;
        perTr.set(h.s.tractate, (perTr.get(h.s.tractate) ?? 0) + 1);
        cands.push(h);
      }
    candidates[w.n] = cands.map((h) => ({ ref: h.s.ref, he: h.s.he, hlStart: h.start, hlEnd: h.end, enHtml: h.s.enHtml, gloss: glossOf(h) }));
    // until then: the main place (exact vowels, recorded in ArtScroll, short) and two other tractates
    const chosen: typeof hits = [];
    const used = new Set<string>();
    // additions: a place where the word is only part of a person's name (scripts/wordlist.ts) is the card's passage
    // only if there is no other (stable sort: the order is otherwise unchanged; the Core is never re-sorted)
    const cardPool = ADDITIONS ? [...pool].sort((a, b) => Number(inName(term, a.s.he.slice(a.end))) - Number(inName(term, b.s.he.slice(b.end)))) : pool;
    for (const h of cardPool) {
      if (chosen.length >= 3) break;
      if (chosen.length && used.has(h.s.tractate)) continue;
      used.add(h.s.tractate);
      chosen.push(h);
    }
    for (const h of cardPool) if (chosen.length < 3 && !chosen.includes(h)) chosen.push(h);
    // Handoff step 5 (17 Dec 2026): an addition whose card passage turned out to be another sense of the word gets its
    // passages from its main-meaning group of All places (results/additions/card-places.json: {"add:w022": [[ref, start], …]},
    // chosen in amudim ArtScroll has read), so every source is compared where the word has the card's meaning
    const fixed = CARD_PLACES[String(w.n)];
    if (fixed) {
      const pick = fixed.map(([ref, st]) => hits.filter((h) => h.s.ref === ref).sort((a, b) => Math.abs(a.start - st) - Math.abs(b.start - st))[0]).filter(Boolean);
      if (pick.length) chosen.splice(0, chosen.length, ...pick);
      else console.log(`${w.n}: card-places.json refs not found among its places — passages unchanged`);
    }
    const top = [...forms.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const vowels: LexInfo['vowels'] = !hits.length ? 'unknown' : forms.has(listed) ? 'same' : 'differs';
    out[w.n] = {
      count: hits.length,
      tractates: tractates.size,
      vowels,
      ...(vowels === 'differs' && top ? { sefariaForm: top } : {}),
      ...(ADDITIONS && w.search && w.search !== w.he ? { bavliForm: w.search } : {}),
      ...(ADDITIONS ? { namePlaces: hits.filter((h) => inName(term, h.s.he.slice(h.end))).length } : {}), // places inside a name
      contexts: chosen.map((h) => {
        return { ref: h.s.ref, he: h.s.he, hlStart: h.start, hlEnd: h.end, enHtml: h.s.enHtml };
      }),
    };
  }
  if (!CAND_ONLY.size) {
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    const prevOut = PART && fs.existsSync(OUT) ? (JSON.parse(fs.readFileSync(OUT, 'utf8')) as { words: Record<string, unknown> }).words : {};
    fs.writeFileSync(OUT, JSON.stringify({ updated: new Date().toISOString(), words: { ...prevOut, ...out } }));
  }
  // the candidates stay private (input of the lexicon stage)
  const CAND = path.join(ADDITIONS ? resultsDir(PRIV) : path.join(PRIV, 'results'), 'lexicon-candidates.json');
  fs.mkdirSync(path.dirname(CAND), { recursive: true });
  const prevCand = (CAND_ONLY.size || PART) && fs.existsSync(CAND) ? JSON.parse(fs.readFileSync(CAND, 'utf8')) : {};
  fs.writeFileSync(CAND, JSON.stringify({ ...prevCand, ...candidates }));
  const v = Object.values(out);
  console.log(
    `${v.length} ${ADDITIONS ? 'additions' : 'words'} · no place found: ${v.filter((x) => !x.count).length} · vowels differ from Sefaria: ${v.filter((x) => x.vowels === 'differs').length} · ${(fs.existsSync(OUT) ? fs.statSync(OUT).size / 1e6 : 0).toFixed(1)} MB`,
  );
}

main();
