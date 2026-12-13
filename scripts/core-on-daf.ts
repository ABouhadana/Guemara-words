// Which Core words appear on each amud of the Bavli (free, from the saved text): public/data/core-on-daf.json
// { "Beitzah 14a": [3, 9, 44, …] } — the Verify filters list the Core words of a chosen tractate or daf.
// Env: PRIVATE_DIR (corpus).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import LEX from '../src/data/lexique-500.json';
import { normWord, stripHtml, wordRegex } from '../src/lib/hebrew';

const PRIVATE = process.env.PRIVATE_DIR || 'private';
const DIR = path.join(PRIVATE, 'corpus', 'bavli');
const fl = (t: unknown): string[] => (typeof t === 'string' ? [t] : Array.isArray(t) ? t.flatMap(fl) : []);
const words = (LEX as { words: { n: number; he: string }[] }).words.map((w) => { const t = w.he.replace(/[?!]/g, '').trim(); return { n: w.n, a: wordRegex(t, false), b: wordRegex(t, true) }; });
const out: Record<string, number[]> = {};
for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.he.json.gz')).sort()) {
  const t = f.slice(0, -11);
  const H = (JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, f))).toString('utf8')) as { text: unknown[] }).text;
  for (let a = 0; a < H.length; a++) {
    const texts = fl(H[a]).map((h) => normWord(stripHtml(h)));
    if (!texts.length) continue;
    const ns = words.filter((w) => texts.some((x) => w.a.test(x) || w.b.test(x))).map((w) => w.n);
    if (ns.length) out[`${t} ${Math.floor(a / 2) + 1}${a % 2 ? 'b' : 'a'}`] = ns;
  }
}
fs.writeFileSync(path.join('public', 'data', 'core-on-daf.json'), JSON.stringify(out));
console.log(Object.keys(out).length, 'amudim', (fs.statSync(path.join('public', 'data', 'core-on-daf.json')).size / 1e6).toFixed(2), 'MB');
