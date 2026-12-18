// Rule test (owner, 18 Dec 2026): every Gemara place each card gets under a given set of matching rules.
// RULES=baseline  the rules of 15 Dec (commit 1bd2a6c, scripts/lexicon.ts): the exact letters (vowels ignored, final
//                 letters as regular ones) with up to 2 prefixes ו/ד; ONLY if that finds nothing and the word has 3+
//                 letters without yud/vav: one yud/vav optional at each spot, prefixes ודהבלכמש (up to 2), final ם/ן alike.
// Cards: Core 500 (listed form) and additions (listed form `he`; their Bavli form is a later rule).
// Output: PRIVATE_DIR/results/rule-tests/places-<RULES>.json  { card: [[ref, start, end, pass], …] }. No API call.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { normalize, normWord, stripHtml } from '../../src/lib/hebrew';
import LEX from '../../src/data/lexique-500.json';
import { additionWords } from '../wordlist';

const PRIV = process.env.PRIVATE_DIR || '../guemara-private';
const DIR = path.join(PRIV, 'corpus', 'bavli');
const RULES = process.env.RULES || 'baseline';
const flatten = (x: unknown, out: string[] = []): string[] => {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) for (const y of x) flatten(y, out);
  return out;
};
const dafOf = (i: number) => `${Math.floor(i / 2) + 1}${i % 2 ? 'b' : 'a'}`;
const read = (f: string) => JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString('utf8')) as { text?: unknown[] };
type Seg = { ref: string; he: string; norm: string; n: ReturnType<typeof normalize> | null };
const segs: Seg[] = [];
for (const t of fs.readdirSync(DIR).filter((f) => f.endsWith('.he.json.gz')).map((f) => f.slice(0, -11)).sort()) {
  const H = read(path.join(DIR, `${t}.he.json.gz`)).text ?? [];
  const E = read(path.join(DIR, `${t}.en.json.gz`)).text ?? [];
  for (let a = 0; a < H.length; a++) {
    const hs = flatten(H[a]);
    const es = flatten(E[a]);
    if (!hs.length || hs.length !== es.length) continue;
    hs.forEach((h, k) => {
      const he = stripHtml(h);
      segs.push({ ref: `${t} ${dafOf(a)}:${k + 1}`, he, norm: ` ${normWord(he)} `, n: null });
    });
  }
}
const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function baseline(term: string): { exact: RegExp; loose: RegExp | null } {
  const tokens = normWord(term).split(' ').filter(Boolean);
  const glued = tokens.length > 1 && tokens[tokens.length - 1].length === 1;
  const isLoose = (t: string) => t.replace(/[וי]/g, '').length >= 3;
  const loose = tokens.some(isLoose);
  const tokRe = (t: string) => {
    if (!isLoose(t)) return esc(t);
    const core = [...t.replace(/[וי]/g, '')].map((c, i, a) => (i === a.length - 1 && (c === 'מ' || c === 'נ') ? '[מנ]' : c));
    return `[וי]?${core.join('[וי]?')}[וי]?`;
  };
  const body = tokens.map((t, i) => (glued && i === tokens.length - 1 ? esc(t) : tokRe(t))).join(' ');
  const end = glued ? '(?=[^ ])' : '(?= |$)';
  return {
    exact: new RegExp(`(?:^| )([וד]{0,2})(${tokens.map(esc).join(' ')})${end}`, 'g'),
    loose: loose ? new RegExp(`(?:^| )([ודהבלכמש]{0,2})(${body})${end}`, 'g') : null,
  };
}
// every match in a segment (the app's lexicon.ts took the first per segment; here every occurrence counts)
function scan(re: RegExp, pass: string): [string, number, number, string][] {
  const out: [string, number, number, string][] = [];
  const probe = new RegExp(re.source);
  for (const s of segs) {
    if (!probe.test(s.norm)) continue;
    s.n ??= normalize(s.he);
    const n = s.n;
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(n.text))) {
      const a = m.index + (m[0].length - m[2].length);
      const b = a + m[2].length;
      let end = n.map[b - 1] + 1;
      while (end < s.he.length && /[\u0591-\u05C7]/.test(s.he[end])) end++;
      out.push([s.ref, n.map[a], end, pass]);
      re.lastIndex = b; // overlapping prefixes: continue after the word
    }
  }
  return out;
}
const cards: { card: string; he: string }[] = [
  ...(LEX as { words: { n: number; he: string }[] }).words.map((w) => ({ card: String(w.n), he: w.he })),
  ...additionWords(PRIV).map((w) => ({ card: String(w.n), he: w.he })),
];
const out: Record<string, [string, number, number, string][]> = {};
let total = 0;
for (const c of cards) {
  const term = c.he.replace(/[?!]/g, '').trim();
  if (RULES !== 'baseline') throw new Error(`unknown RULES ${RULES}`);
  const r = baseline(term);
  let hits = scan(r.exact, 'exact');
  if (!hits.length && r.loose) hits = scan(r.loose, 'yud-vav (old)');
  out[c.card] = hits;
  total += hits.length;
}
fs.mkdirSync(path.join(PRIV, 'results', 'rule-tests'), { recursive: true });
const f = path.join(PRIV, 'results', 'rule-tests', `places-${RULES}.json`);
fs.writeFileSync(f, JSON.stringify({ rules: RULES, segments: segs.length, cards: cards.length, places: total, words: out }));
const none = cards.filter((c) => !out[c.card].length).map((c) => c.card);
const loose = cards.filter((c) => out[c.card][0]?.[3] !== 'exact' && out[c.card].length).map((c) => c.card);
console.log(`${RULES}: ${cards.length} cards, ${total.toLocaleString()} places; no place: ${none.length} (${none.slice(0, 20).join(' ')}); found only by the old yud/vav pass: ${loose.length} (${loose.join(' ')})`);
