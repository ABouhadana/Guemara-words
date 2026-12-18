// Whole Talmud Bavli, Rashi and Tosafot from Sefaria's official export (Sefaria-Export, Google Cloud Storage).
// Downloaded once per run, in one go, as Sefaria asks for bulk use (no page-by-page API calls).
// Used only to COUNT terms: in the tractate being studied, in the whole Bavli, and in Rashi/Tosafot.
import fs from 'node:fs';
import path from 'node:path';
import { normWord, stripHtml, yvAllowed, yvLooseSource } from '../src/lib/hebrew';

const INDEX_URL = process.env.EXPORT_INDEX || 'https://raw.githubusercontent.com/Sefaria/Sefaria-Export/master/books.json';
const DIR = process.env.CORPUS_DIR || '.corpus';
const BAVLI_VERSION = 'William Davidson Edition - Aramaic'; // same text as the app, without vowels (smaller)
const COMM_VERSION = 'Vilna Edition';

type Book = { title: string; language: string; versionTitle: string; categories: string[]; json_url: string };

export type Corpus = {
  bavli: Map<string, string>; // tractate → normalized text, padded with spaces
  rashi: string;
  tosafot: string;
  words: { bavli: number; rashi: number; tosafot: number };
};

const flatten = (x: unknown, out: string[] = []): string[] => {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) for (const y of x) flatten(y, out);
  return out;
};

/** Normalized text of one export file: no vowels, final letters folded, punctuation → space. */
function normText(file: string): string {
  const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { text?: unknown };
  return ' ' + flatten(data.text).map((t) => normWord(stripHtml(t))).filter(Boolean).join(' ') + ' ';
}

async function download(url: string, file: string) {
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url);
    if (res.ok) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      return;
    }
    if (attempt >= 3) throw new Error(`${res.status} for ${url}`);
    await new Promise((r) => setTimeout(r, 3000 * attempt));
  }
}

let indexP: Promise<{ books: Book[] }> | null = null;
const exportIndex = () => (indexP ??= fetch(INDEX_URL).then((r) => r.json() as Promise<{ books: Book[] }>));

export async function loadCorpus(log: (m: string) => void): Promise<Corpus> {
  const index = await exportIndex();
  const he = index.books.filter((b) => b.language === 'Hebrew' && b.categories[0] === 'Talmud' && b.categories[1] === 'Bavli');
  const base = he.filter((b) => b.versionTitle === BAVLI_VERSION && !b.title.includes(' on '));
  const comm = (who: string) => he.filter((b) => b.versionTitle === COMM_VERSION && b.categories.includes(who) && b.title.startsWith(`${who} on `));
  const jobs = [
    ...base.map((b) => ({ kind: 'bavli', name: b.title, url: b.json_url })),
    ...comm('Rashi').map((b) => ({ kind: 'rashi', name: b.title, url: b.json_url })),
    ...comm('Tosafot').map((b) => ({ kind: 'tosafot', name: b.title, url: b.json_url })),
  ];
  log(`Sefaria export: ${base.length} tractates, Rashi and Tosafot (${jobs.length} files)`);
  for (let i = 0; i < jobs.length; i += 6) {
    await Promise.all(jobs.slice(i, i + 6).map((j) => download(j.url, path.join(DIR, j.kind, `${j.name}.json`))));
  }
  const bavli = new Map<string, string>();
  let rashi = '';
  let tosafot = '';
  for (const j of jobs) {
    const t = normText(path.join(DIR, j.kind, `${j.name}.json`));
    if (j.kind === 'bavli') bavli.set(j.name, t);
    else if (j.kind === 'rashi') rashi += t;
    else tosafot += t;
  }
  const words = (t: string) => t.split(' ').filter(Boolean).length;
  const c: Corpus = { bavli, rashi, tosafot, words: { bavli: [...bavli.values()].reduce((n, t) => n + words(t), 0), rashi: words(rashi), tosafot: words(tosafot) } };
  log(`Sefaria export loaded: ${c.words.bavli.toLocaleString()} words of Bavli, ${c.words.rashi.toLocaleString()} of Rashi, ${c.words.tosafot.toLocaleString()} of Tosafot`);
  return c;
}

const cache = new Map<string, number>();
/** Occurrences of a term (vowels ignored), alone or with one prefix letter (ו ד ב ל ה מ כ ש). */
export function countIn(text: string, term: string, label: string): number {
  const t = normWord(term);
  if (!t) return 0;
  const k = `${label}|${t}`;
  const hit = cache.get(k);
  if (hit != null) return hit;
  const re = new RegExp(` [ודבלהמכש]?${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?= )`, 'g');
  let n = (text.match(re) ?? []).length;
  // owner rule 17 Dec: only if the exact spelling is not found, every combination with/without yud and vav
  if (!n && yvAllowed(t)) n = (text.match(new RegExp(` [ודבלהמכש]?${yvLooseSource(t)}(?= )`, 'g')) ?? []).length;
  cache.set(k, n);
  return n;
}

export function countTalmud(c: Corpus, term: string): number {
  let n = 0;
  for (const [name, text] of c.bavli) n += countIn(text, term, name);
  return n;
}

export function countTractate(c: Corpus, tractate: string, term: string): number | undefined {
  const text = c.bavli.get(tractate);
  return text == null ? undefined : countIn(text, term, tractate);
}

/**
 * Rashi/Tosafot label for a core word, from the counts: a word is a commentary word when it is rare in the
 * Gemara itself (under 100 occurrences in the whole Bavli) and its rate (per word of text) in Rashi + Tosafot
 * is at least 3 times its rate in the Gemara.
 */
export function commentaryTag(c: Corpus, term: string): { bavli: number; comm: number; src: 'rashi' | 'comm' | null } {
  const bavli = countTalmud(c, term);
  const rashi = countIn(c.rashi, term, 'rashi');
  const tosafot = countIn(c.tosafot, term, 'tosafot');
  const rate = (n: number, w: number) => (w ? n / w : 0);
  const rb = rate(bavli, c.words.bavli);
  const rr = rate(rashi, c.words.rashi);
  const rt = rate(tosafot, c.words.tosafot);
  const rc = rate(rashi + tosafot, c.words.rashi + c.words.tosafot);
  let src: 'rashi' | 'comm' | null = null;
  if (bavli < 100 && rashi + tosafot >= 20 && rc >= 3 * rb) src = rr >= 3 * rb && rt < rb * 1.5 ? 'rashi' : 'comm';
  return { bavli, comm: rashi + tosafot, src };
}

// ---------- page text from the export (lighter on Sefaria: only the English still comes from the API) ----------
const VOCALIZED = 'William Davidson Edition - Vocalized Aramaic'; // the Aramaic the app shows
const tractateText = new Map<string, Promise<unknown[] | null>>();

/** Position of a daf in the export's list of amudim: 2a → 2, 2b → 3 (index 0 and 1 are the empty 1a/1b). */
export function amudIndex(daf: string): number {
  const m = /^(\d+)([ab])$/.exec(daf);
  if (!m) return -1;
  return (Number(m[1]) - 1) * 2 + (m[2] === 'b' ? 1 : 0);
}

/**
 * Vocalized Aramaic segments of one daf, from the export (downloaded once per tractate).
 * Returns null if the tractate or the daf is not in the export; the caller then asks the API.
 */
export async function exportDaf(tractate: string, daf: string): Promise<string[] | null> {
  let p = tractateText.get(tractate);
  if (!p) {
    p = (async () => {
      const book = (await exportIndex()).books.find((b) => b.title === tractate && b.language === 'Hebrew' && b.versionTitle === VOCALIZED);
      if (!book) return null;
      const file = path.join(DIR, 'vocalized', `${tractate}.json`);
      await download(book.json_url, file);
      const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { text?: unknown };
      return Array.isArray(data.text) ? (data.text as unknown[]) : null;
    })().catch(() => null);
    tractateText.set(tractate, p);
  }
  const all = await p;
  const amud = all?.[amudIndex(daf)];
  const segs = flatten(amud);
  return segs.length ? segs : null;
}

export const EXPORT_HE_VERSION = VOCALIZED;

// ---------- other places in the Talmud: Aramaic and English segments (export, William Davidson edition) ----------
const EN_VERSION = 'William Davidson Edition - English';
export type OccSeg = { ref: string; he: string; enHtml: string; norm: string };
export type Occurrences = { tractates: { name: string; norm: string; segs: OccSeg[] }[] };

const dafOf = (i: number) => `${Math.floor(i / 2) + 1}${i % 2 ? 'b' : 'a'}`;

/**
 * Every segment of the Bavli with its English, from the export (downloaded once per run). Amudim whose Aramaic
 * and English do not line up segment by segment are left out.
 */
export async function loadOccurrences(log: (m: string) => void): Promise<Occurrences> {
  const index = await exportIndex();
  const bavli = (lang: string, version: string) =>
    index.books.filter((b) => b.language === lang && b.categories[0] === 'Talmud' && b.categories[1] === 'Bavli' && b.versionTitle === version && !b.title.includes(' on '));
  const he = bavli('Hebrew', BAVLI_VERSION);
  const en = new Map(bavli('English', EN_VERSION).map((b) => [b.title, b]));
  const jobs = he.filter((b) => en.has(b.title));
  for (let i = 0; i < jobs.length; i += 6) {
    await Promise.all(
      jobs.slice(i, i + 6).flatMap((b) => [
        download(b.json_url, path.join(DIR, 'bavli', `${b.title}.json`)),
        download(en.get(b.title)!.json_url, path.join(DIR, 'english', `${b.title}.json`)),
      ]),
    );
  }
  const out: Occurrences = { tractates: [] };
  let n = 0;
  for (const b of jobs) {
    const H = (JSON.parse(fs.readFileSync(path.join(DIR, 'bavli', `${b.title}.json`), 'utf8')) as { text?: unknown[] }).text ?? [];
    const E = (JSON.parse(fs.readFileSync(path.join(DIR, 'english', `${b.title}.json`), 'utf8')) as { text?: unknown[] }).text ?? [];
    const segs: OccSeg[] = [];
    for (let a = 0; a < H.length; a++) {
      const hs = flatten(H[a]);
      const es = flatten(E[a]);
      if (!hs.length || hs.length !== es.length) continue;
      hs.forEach((h, k) => {
        const t = stripHtml(h);
        segs.push({ ref: `${b.title} ${dafOf(a)}:${k + 1}`, he: t, enHtml: es[k], norm: ` ${normWord(t)} ` });
      });
    }
    n += segs.length;
    out.tractates.push({ name: b.title, norm: segs.map((s) => s.norm).join(''), segs });
  }
  log(`Other places: ${n.toLocaleString()} segments with their English in ${out.tractates.length} tractates`);
  return out;
}

/**
 * Up to `max` other places where a term appears, spread over the tractates (at most 2 per tractate, taken in
 * turn), never the segment of the card itself.
 */
export function findOccurrences(o: Occurrences, term: string, exclude: string, max = 10, loose = false): OccSeg[] {
  const t = normWord(term);
  if (!t) return [];
  const re = loose
    ? new RegExp(` [ודבלהמכש]?${yvLooseSource(t)}(?= )`)
    : new RegExp(` [ודבלהמכש]?${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?= )`);
  const per: OccSeg[][] = [];
  for (const tr of o.tractates) {
    if (!loose && !tr.norm.includes(t)) continue;
    const hits: OccSeg[] = [];
    for (const s of tr.segs) {
      if (s.ref === exclude || !re.test(s.norm)) continue;
      hits.push(s);
      if (hits.length >= 2) break;
    }
    if (hits.length) per.push(hits);
  }
  const out: OccSeg[] = [];
  for (let k = 0; out.length < max && per.some((h) => k < h.length); k++) for (const h of per) if (h[k] && out.length < max) out.push(h[k]);
  // owner rule 17 Dec: only if the exact spelling is not found, every combination with/without yud and vav
  if (!out.length && !loose && yvAllowed(t)) return findOccurrences(o, term, exclude, max, true);
  return out;
}
