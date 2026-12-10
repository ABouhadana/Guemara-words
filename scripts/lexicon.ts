// Lexique 500: for every word of the list, places in the Bavli where it appears (Aramaic and Sefaria's English),
// how often it appears, and whether Sefaria vocalizes it the same way. No AI, no cost.
//
// Run: BAVLI_DIR=<folder with the export files> npx tsx scripts/lexicon.ts
//   The folder holds, for each tractate, "<Tractate>.he.json.gz" (William Davidson Edition - Vocalized Aramaic)
//   and "<Tractate>.en.json.gz" (William Davidson Edition - English), as saved once in the private repository
//   (corpus/bavli). Output: public/data/lexicon.json.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { normalize, normWord, stripHtml } from '../src/lib/hebrew';
import LEX from '../src/data/lexique-500.json';

type Word = { n: number; level: number; series: number; theme: string; he: string; en: string; fr: string };
export type LexContext = { ref: string; he: string; hlStart: number; hlEnd: number; enHtml: string };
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
const OUT = path.join('public', 'data', 'lexicon.json');
const MAX_CONTEXTS = 3;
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
  const words = (LEX as { words: Word[] }).words;
  const segs = loadSegs();
  console.log(`${segs.length.toLocaleString()} segments`);
  const out: Record<string, LexInfo> = {};
  for (const w of words) {
    const term = w.he.replace(/[?!]/g, '').trim();
    const tokens = normWord(term).split(' ').filter(Boolean);
    const glued = tokens.length > 1 && tokens[tokens.length - 1].length === 1;
    // Spelling may differ from Sefaria's (with or without ו/י, final ם/ן): in a word of 3 letters or more (ו/י not
    // counted), every ו/י is optional and one may be added between letters. Shorter words must match exactly.
    const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const isLoose = (t: string) => t.replace(/[וי]/g, '').length >= 3;
    const loose = tokens.some(isLoose);
    const tokRe = (t: string) => {
      if (!isLoose(t)) return esc(t);
      const core = [...t.replace(/[וי]/g, '')].map((c, i, a) => (i === a.length - 1 && (c === 'מ' || c === 'נ') ? '[מנ]' : c));
      return `[וי]?${core.join('[וי]?')}[וי]?`;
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
    if (!r.hits.length && loose) r = scan(looseRe);
    const { hits, forms, tractates } = r;
    // contexts: exact vocalization first, short segments first, spread over the tractates (one per tractate in turn)
    // a sentence that reads well on a phone: not too long (Aramaic and English), not a fragment
    const size = (h: Hit) => Math.abs(h.s.he.length + h.s.enHtml.replace(/<[^>]+>/g, '').length / 2 - 220);
    const pool = [...hits].sort((a, b) => Number(b.same) - Number(a.same) || Number(b.exactCons) - Number(a.exactCons) || Number(inArt(b.s.ref)) - Number(inArt(a.s.ref)) || Number(a.s.he.length > MAX_LEN) - Number(b.s.he.length > MAX_LEN) || size(a) - size(b));
    const chosen: typeof hits = [];
    const used = new Set<string>();
    for (const h of pool) {
      if (chosen.length >= MAX_CONTEXTS) break;
      if (!chosen.length && inArt(h.s.ref)) { used.add(h.s.tractate); chosen.push(h); continue; }
      if (used.has(h.s.tractate)) continue;
      used.add(h.s.tractate);
      chosen.push(h);
    }
    for (const h of pool) if (chosen.length < MAX_CONTEXTS && !chosen.includes(h)) chosen.push(h);
    const top = [...forms.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const vowels: LexInfo['vowels'] = !hits.length ? 'unknown' : forms.has(target) ? 'same' : 'differs';
    out[w.n] = {
      count: hits.length,
      tractates: tractates.size,
      vowels,
      ...(vowels === 'differs' && top ? { sefariaForm: top } : {}),
      contexts: chosen.map((h) => ({ ref: h.s.ref, he: h.s.he, hlStart: h.start, hlEnd: h.end, enHtml: h.s.enHtml })),
    };
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ updated: new Date().toISOString(), words: out }));
  const v = Object.values(out);
  console.log(
    `${v.length} words · no place found: ${v.filter((x) => !x.count).length} · vowels differ from Sefaria: ${v.filter((x) => x.vowels === 'differs').length} · ${(fs.statSync(OUT).size / 1e6).toFixed(1)} MB`,
  );
}

main();
