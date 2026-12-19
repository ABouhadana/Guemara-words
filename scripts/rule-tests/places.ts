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
process.env.WORDLIST = 'additions'; // so wordlist.inName applies (it is only used for additions here)
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { additionWords, inName } = require('../wordlist') as typeof import('../wordlist');
import LEXINFO from '../../public/data/lexicon.json';

const PRIV = process.env.PRIVATE_DIR || '../guemara-private';
const DIR = path.join(PRIV, 'corpus', 'bavli');
// RULES: 'baseline' or 'baseline+rule+rule…' (cumulative), rules in the order they were added:
//   forms      (17 Dec) Core: also the Gemara spellings: those read in the 17 Dec All-places run (results/places-update/<n>.json
//              "why": "spelling (a / b / c)", 22 words incl. 127 מוּתָּר) and gemaraForm in lexicon.json (170/240/363/418/480)
//   prefix237  (17 Dec) card 237 מִדְּ: every word beginning with the prefix (with its vowels), optional ו before it
//   addform    (17 Dec) additions searched in their Bavli form (bavli_form) instead of the listed form
//   vowelsplit (17 Dec) an addition with the same letters as another card but other vowels keeps only places with its vowels
//   names      (17 Dec) additions: a place inside a person's name is left out
//   yv2        (17-18 Dec) the yud/vav pass with every combination (any number of י/ו at each spot), 3+ letters
//   vowelsall  (tightening tested 18 Dec) the vowel rule for Core cards too: a card with the same letters as another card
//              but other vowels keeps only the places with its own vowels (323 אִין / אֵין, 402 עֵד / עַד, 259 אִימָּא / אֵימָא)
//   yvguard    (tightening tested 18 Dec) the yud/vav pass never takes a word spelt exactly as another card
//              (332 מְיוּתָּר must not take מותר, card 127)
//   pfxphrase  (tested 18 Dec) cards of 2+ words: the exact pass also takes the prefixes ה ב ל כ מ ש (מָה לְהַצַּד הַשָּׁוֶה, 250;
//              מֵעֵדִים זוֹמְמִין, 413), as the old yud/vav pass did; never when the whole word is another card's spelling
//   pfxall     (tested 18 Dec) the same for every card
//   names81    (owner 19 Dec) a personal name does not count for a card like w081 רָמֵי "he raises a contradiction":
//              רמי followed by בר / בריה (Rami bar Chama, Rami son of Rav Yeiva) is left out. Unlike "names", בְּרֵיהּ
//              "son of" (w098) keeps its patronymic places: there it is the word's own meaning
//   yes323     (tested 18 Dec) Sefaria often vowels "yes" as אֵין: אֵין followed by a comma or dash, or by הָכִי נָמֵי, is
//              card 323 אִין "yes" (and not w002 אֵין "there is no") whatever its vowels
const RULES = process.env.RULES || 'baseline';
const ON = new Set(RULES.split('+').slice(1));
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
const BYREF = new Map(segs.map((s) => [s.ref, s.he]));
const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function baseline(term: string, yv2 = false, pfx = false): { exact: RegExp; loose: RegExp | null } {
  const tokens = normWord(term).split(' ').filter(Boolean);
  const glued = tokens.length > 1 && tokens[tokens.length - 1].length === 1;
  const isLoose = (t: string) => t.replace(/[וי]/g, '').length >= 3;
  const loose = tokens.some(isLoose);
  const tokRe = (t: string) => {
    if (!isLoose(t)) return esc(t);
    const core = [...t.replace(/[וי]/g, '')].map((c, i, a) => (i === a.length - 1 && (c === 'מ' || c === 'נ') ? '[מנ]' : c));
    return yv2 ? `[וי]*${core.join('[וי]*')}[וי]*` : `[וי]?${core.join('[וי]?')}[וי]?`;
  };
  const body = tokens.map((t, i) => (glued && i === tokens.length - 1 ? esc(t) : tokRe(t))).join(' ');
  const end = glued ? '(?=[^ ])' : '(?= |$)';
  return {
    exact: new RegExp(`(?:^| )(${pfx ? '[ודהבלכמש]' : '[וד]'}{0,2})(${tokens.map(esc).join(' ')})${end}`, 'g'),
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
const INFO = (LEXINFO as unknown as { words: Record<string, { gemaraForm?: string }> }).words;
const FORMS: Record<string, string[]> = {};
for (const f of fs.readdirSync(path.join(PRIV, 'results', 'places-update'))) {
  if (!f.endsWith('.json') || f.startsWith('_')) continue;
  const why = (JSON.parse(fs.readFileSync(path.join(PRIV, 'results', 'places-update', f), 'utf8')) as { why?: string }).why ?? '';
  const m = /^spelling \((.*)\)$/.exec(why);
  if (m) FORMS[f.slice(0, -5)] = m[1].split(' / ').map((x) => x.trim()).filter(Boolean);
}
const AW = additionWords(PRIV);
const cards: { card: string; he: string; forms: string[]; add: boolean }[] = [
  ...(LEX as { words: { n: number; he: string }[] }).words.map((w) => ({ card: String(w.n), he: w.he, add: false,
    forms: ON.has('forms') ? [...new Set([...(FORMS[String(w.n)] ?? []), ...(INFO[w.n]?.gemaraForm ? [INFO[w.n].gemaraForm!] : [])])].filter((x) => x !== w.he) : [] })),
  ...AW.map((w) => ({ card: String(w.n), he: ON.has('addform') ? w.search : w.he, forms: [], add: true })),
];
// vowels: as places-update.ts (prefixKey / vowelKey / sameVowels)
const ACC = /[\u0591-\u05AF\u05BD\u05BF\u05C0\u05C3-\u05C6]/g;
const prefixKey = (s: string) => {
  const out: string[] = [];
  for (const ch of s.normalize('NFC').replace(ACC, '')) {
    if (/[\u05D0-\u05EA]/.test(ch)) out.push(ch);
    else if (out.length) out[out.length - 1] += ch;
  }
  return out.map((x) => x[0] + [...x.slice(1)].sort().join(''));
};
const FIN: Record<string, string> = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
const vowelKey = (s: string) => {
  const k = prefixKey(s.replace(/\u05C7/g, '\u05B8').replace(/[^\u05D0-\u05EA\u0591-\u05C7 ]/g, '')).map((x) => (FIN[x[0]] ?? x[0]) + x.slice(1));
  if (k.length) k[0] = k[0].replace('\u05BC', '');
  return k;
};
const sameVowels = (found: string, want: string) => {
  const a = vowelKey(found), b = vowelKey(want);
  for (let cut = 0; cut <= Math.min(2, a.length - b.length); cut++) {
    const t = a.slice(cut);
    if (t.length !== b.length || (cut && !t.length)) continue;
    const t0 = [t[0].replace('\u05BC', ''), ...t.slice(1)];
    if (t0.every((x, i) => x === b[i])) return true;
  }
  return false;
};
const split = new Set<string>();
if (ON.has('vowelsplit')) {
  const vk = (x: string) => vowelKey(x).join('|');
  const all = [...AW.map((x) => ({ id: String(x.n), he: x.search })), ...(LEX as { words: { n: number; he: string }[] }).words.map((x) => ({ id: String(x.n), he: (INFO[x.n]?.gemaraForm || x.he).replace(/[?!.]/g, '') }))];
  for (const a of AW) for (const c of all) if (c.id !== String(a.n) && normWord(c.he) === normWord(a.search) && vk(c.he) !== vk(a.search)) split.add(String(a.n));
  if (ON.has('vowelsall')) {
    // only between two different words: the meanings share no word (23 קַשְׁיָא / 24 קֻשְׁיָא are one word listed twice)
    const EN = new Map<string, Set<string>>([...(LEX as { words: { n: number; en: string }[] }).words.map((w) => [String(w.n), w.en] as [string, string]), ...AW.map((w) => [String(w.n), w.en] as [string, string])]
      .map(([k, e]) => [k, new Set(e.toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[^a-z]+/).filter((x) => x.length > 2 && !['the', 'and', 'for', 'from', 'that', 'this', 'with'].includes(x)))]));
    const disjoint = (a: string, b: string) => ![...(EN.get(a) ?? [])].some((x) => EN.get(b)?.has(x));
    for (const a of all) for (const c of all) if (c.id !== a.id && normWord(c.he) === normWord(a.he) && vk(c.he) !== vk(a.he) && disjoint(a.id, c.id)) split.add(a.id);
  }
}
// spellings of every card (listed form and Gemara form), for yvguard
const SPELL = new Map<string, Set<string>>();
for (const c of cards) for (const f of [c.he, ...c.forms]) {
  const k = normWord(f.replace(/[?!.]/g, '').trim());
  if (!SPELL.has(k)) SPELL.set(k, new Set());
  SPELL.get(k)!.add(c.card);
}
function isYes(he: string, end: number) {
  const t = he.slice(end, end + 20).replace(/[\u0591-\u05C7]/g, '');
  return /^\s*[,–—\-:;.?]/.test(t) || /^\s*הכי נמי/.test(t);
}
function prefixPlaces(prefix: string): [string, number, number, string][] {
  const want = prefixKey(prefix);
  const out: [string, number, number, string][] = [];
  for (const s of segs)
    for (const m of s.he.matchAll(/[\u05D0-\u05EA\u0591-\u05C7]+/g)) {
      const k = prefixKey(m[0]);
      const at = k[0]?.[0] === 'ו' && k.length > want.length + 1 ? 1 : 0;
      if (k.length <= want.length + at || !want.every((x, i) => k[at + i] === x)) continue;
      out.push([s.ref, m.index!, m.index! + m[0].length, 'prefix237']);
    }
  return out;
}
const out: Record<string, [string, number, number, string][]> = {};
let total = 0;
for (const c of cards) {
  const term = c.he.replace(/[?!]/g, '').trim();
  if (!RULES.startsWith('baseline')) throw new Error(`unknown RULES ${RULES}`);
  let hits: [string, number, number, string][];
  if (ON.has('prefix237') && c.card === '237') hits = prefixPlaces(c.he);
  else {
    const pfx = ON.has('pfxall') || (ON.has('pfxphrase') && normWord(term).trim().includes(' '));
    const r = baseline(term, ON.has('yv2'), pfx);
    hits = scan(r.exact, 'exact');
    const seen = new Set(hits.map((h) => `${h[0]}|${h[1]}`));
    for (const f of c.forms) for (const h of scan(baseline(f.replace(/[?!.]/g, '').trim(), false, pfx).exact, 'forms')) if (!seen.has(`${h[0]}|${h[1]}`)) { hits.push(h); seen.add(`${h[0]}|${h[1]}`); }
    if (!hits.length && r.loose) {
      hits = scan(r.loose, ON.has('yv2') ? 'yud-vav (yv2)' : 'yud-vav (old)');
      if (ON.has('yvguard'))
        hits = hits.filter((h) => {
          const k = normWord(BYREF.get(h[0])!.slice(h[1], h[2]));
          const owners = SPELL.get(k);
          return !owners || owners.has(c.card) || [...owners].every((o) => o === c.card);
        });
    }
  }
  if (ON.has('pfxphrase') || ON.has('pfxall'))
    hits = hits.filter((h) => {
      const he = BYREF.get(h[0])!;
      const st = he.lastIndexOf(' ', h[1] - 1) + 1;
      if (st === h[1]) return true;
      const pre = normWord(he.slice(st, h[1]));
      if (/^[וד]*$/.test(pre)) return true;
      const whole = normWord(he.slice(st, h[2]));
      const owners = SPELL.get(whole);
      return !owners || owners.has(c.card);
    });
  if (ON.has('yes323') && (c.card === '323' || c.card === 'add:w002')) {
    if (c.card === '323') {
      const seen = new Set(hits.map((h) => `${h[0]}|${h[1]}`));
      for (const h of scan(baseline('אין').exact, 'yes323')) if (!seen.has(`${h[0]}|${h[1]}`) && isYes(BYREF.get(h[0])!, h[2])) hits.push(h);
    } else hits = hits.filter((h) => !isYes(BYREF.get(h[0])!, h[2]));
  }
  if (ON.has('names81') && normWord(c.he).replace(/ /g, '') === normWord('רמי'))
    hits = hits.filter((h) => !/^(בר|בריה)( |$)/.test(normWord(BYREF.get(h[0])!.slice(h[2], h[2] + 40)).trim()));
  if ((c.add && ON.has('names')) || split.has(c.card)) {
    hits = hits.filter((h) => {
      const he = BYREF.get(h[0])!;
      if (c.add && ON.has('names') && inName(he.slice(h[1], h[2]), he.slice(h[2], h[2] + 40))) return false;
      if (split.has(c.card) && !sameVowels(he.slice(h[1], h[2]), c.he) && !(ON.has('yes323') && c.card === '323' && isYes(he, h[2]))) return false;
      return true;
    });
  }
  out[c.card] = hits;
  total += hits.length;
}
fs.mkdirSync(path.join(PRIV, 'results', 'rule-tests'), { recursive: true });
const f = path.join(PRIV, 'results', 'rule-tests', `places-${RULES}.json`);
fs.writeFileSync(f, JSON.stringify({ rules: RULES, segments: segs.length, cards: cards.length, places: total, words: out }));
const none = cards.filter((c) => !out[c.card].length).map((c) => c.card);
const loose = cards.filter((c) => out[c.card][0]?.[3] !== 'exact' && out[c.card].length).map((c) => c.card);
console.log(`${RULES}: ${cards.length} cards, ${total.toLocaleString()} places; no place: ${none.length} (${none.slice(0, 20).join(' ')}); found only by the old yud/vav pass: ${loose.length} (${loose.join(' ')})`);
