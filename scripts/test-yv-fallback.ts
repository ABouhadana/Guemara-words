// Test of the owner's yud/vav rule (17 Dec 2026): exact spelling first; only if not found, every combination with or
// without yud and vav. Does the second pass find the right word, or bring in other words? No API call: reads the saved
// Bavli (PRIVATE_DIR/corpus/bavli) and the saved Sefaria answers (PRIVATE_DIR/cache/sefaria).
// Run: node --experimental-strip-types scripts/test-yv-fallback.ts > out.json
// A. Gemara places (scripts/lexicon.ts / places-update.ts): for every Core word, addition and option that the exact
//    search never finds, the places the OLD second pass ([וי]? and 3+ letters) and the NEW one ([וי]*, any length) find,
//    and which written forms they are.
// B. Steinsaltz HE pairs (scripts/lexicon-sources.ts): at every saved place, which pairs are found only by the new pass.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { noYV, normWord, stripHtml, normalize } from '../src/lib/hebrew.ts';

const PRIVATE = process.env.PRIVATE_DIR || '/home/user/Guemara-private';
const WORDS = '/home/user/guemara-words';
const J = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8'));
const flat = (x: unknown, out: string[] = []): string[] => {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) for (const y of x) flat(y, out);
  return out;
};

// ---------- the words and their searched forms ----------
type W = { id: string; he: string; search: string };
const words: W[] = [];
const L5 = J(path.join(WORDS, 'src/data/lexique-500.json')).words as { n: number; he: string }[];
const info = J(path.join(WORDS, 'public/data/lexicon.json')).words as Record<string, { gemaraForm?: string }>;
for (const w of L5) words.push({ id: String(w.n), he: w.he, search: (info[w.n]?.gemaraForm ?? w.he).replace(/[?!]/g, '').trim() });
for (const line of fs.readFileSync(path.join(PRIVATE, 'additions/candidates-178.tsv'), 'utf8').trim().split('\n').slice(1)) {
  const [id, he, , bf] = line.split('\t');
  words.push({ id, he, search: (bf || he).replace(/[?!]/g, '').trim() });
}
for (const o of J(path.join(PRIVATE, 'options/new-senses.json')) as { id: string; he: string; search: string }[]) words.push({ id: o.id, he: o.he, search: o.search.replace(/[?!]/g, '').trim() });

// ---------- A. Gemara places ----------
const segs: string[] = [];
for (const f of fs.readdirSync(path.join(PRIVATE, 'corpus/bavli')).filter((f) => f.endsWith('.he.json.gz'))) {
  const d = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(PRIVATE, 'corpus/bavli', f))).toString('utf8'));
  for (const s of flat(d.text)) segs.push(' ' + normWord(stripHtml(s)) + ' ');
}
const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function regexes(term: string) {
  const tokens = normWord(term).split(' ').filter(Boolean);
  const glued = tokens.length > 1 && tokens[tokens.length - 1].length === 1;
  const tail = glued ? '(?=[^ ])' : '(?= |$)';
  const mk = (isLoose: (t: string) => boolean, opt: string) => {
    const tokRe = (t: string) => {
      if (!isLoose(t)) return esc(t);
      const core = [...t.replace(/[וי]/g, '')].map((c, i, a) => (i === a.length - 1 && (c === 'מ' || c === 'נ') ? '[מנ]' : c));
      return `${opt}${core.join(opt)}${opt}`;
    };
    const loose = tokens.some(isLoose);
    const body = tokens.map((t, i) => (glued && i === tokens.length - 1 ? esc(t) : tokRe(t))).join(' ');
    return loose ? new RegExp(`(?:^| )([ודהבלכמש]{0,2})(${body})${tail}`, 'g') : null;
  };
  return {
    exact: new RegExp(`(?:^| )([וד]{0,2})(${tokens.map(esc).join(' ')})${tail}`, 'g'),
    old: mk((t) => t.replace(/[וי]/g, '').length >= 3, '[וי]?'),
    neu: mk((t) => t.replace(/[וי]/g, '').length >= 3, '[וי]*'),
  };
}
function scan(re: RegExp | null) {
  const forms = new Map<string, number>();
  let n = 0;
  if (!re) return { n, forms };
  for (const s of segs) for (const m of s.matchAll(re)) { n++; forms.set(m[1] + m[2], (forms.get(m[1] + m[2]) ?? 0) + 1); }
  return { n, forms };
}
const A: unknown[] = [];
for (const w of words) {
  const r = regexes(w.search);
  if (scan(r.exact).n) continue; // the second pass runs only when the exact spelling is never found
  const o = scan(r.old), nw = scan(r.neu);
  const top = (f: Map<string, number>) => [...f].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k} ×${v}`);
  A.push({ id: w.id, he: w.he, search: w.search, old: o.n, new: nw.n, oldForms: top(o.forms), newForms: top(nw.forms) });
}

// ---------- B. Steinsaltz HE pairs ----------
const cacheFile = (url: string) => {
  const h = crypto.createHash('sha1').update(url).digest('hex');
  return path.join(PRIVATE, 'cache', 'sefaria', h.slice(0, 2), `${h}.json`);
};
const lettersOf = (s: string) => normWord(s).replace(/ /g, '');
const B: unknown[] = [];
let places = 0, noCache = 0, exactFound = 0, none = 0;
for (const dir of ['results', 'results/additions', 'results/options']) {
  const C = J(path.join(PRIVATE, dir, 'lexicon-contexts.json')) as Record<string, { ref: string; he: string; hlStart: number; hlEnd: number }[]>;
  for (const [k, cs] of Object.entries(C))
    for (const c of cs) {
      places++;
      const f = cacheFile(`/api/v3/texts/${encodeURIComponent(`Steinsaltz on ${c.ref}`)}?version=hebrew`);
      if (!fs.existsSync(f)) { noCache++; continue; }
      const d = J(f);
      const html = flat(d?.versions?.find((v: { language?: string }) => v.language === 'he')?.text ?? d?.versions?.[0]?.text).join(' ');
      const pairs = [...html.matchAll(/<b>([\s\S]*?)<\/b>/g)].map((m) => stripHtml(m[1]).trim());
      const want = lettersOf(c.he.slice(c.hlStart, c.hlEnd));
      const ex = pairs.find((p) => lettersOf(p) === want) ?? pairs.find((p) => lettersOf(p).includes(want) && want.length >= 2) ?? pairs.find((p) => want.includes(lettersOf(p)) && lettersOf(p).length >= 2);
      if (ex) { exactFound++; continue; }
      const yv = noYV(want).length < 3 ? undefined : pairs.find((p) => noYV(lettersOf(p)) === noYV(want)) ?? pairs.find((p) => noYV(lettersOf(p)).includes(noYV(want)) && noYV(want).length >= 2);
      if (!yv) { none++; continue; }
      B.push({ word: k, ref: c.ref, ours: c.he.slice(c.hlStart, c.hlEnd), steinsaltz: yv });
    }
}
console.log(JSON.stringify({ A: { wordsNeverFoundExactly: A.length, items: A }, B: { places, noCache, exactFound, notFound: none, foundOnlyByYudVav: B.length, items: B } }, null, 1));
