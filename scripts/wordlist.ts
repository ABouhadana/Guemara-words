// Which word list the Lexique stages work on (owner, 2026-12-16).
//
//   WORDLIST unset or "core"  the Lexique 500: src/data/lexique-500.json, public/data/lexicon*.json, PRIVATE_DIR/results.
//                             Nothing in this file changes what a Core run reads, writes or asks.
//   WORDLIST=additions        the proposed additions to the Core (PRIVATE_DIR/additions/candidates-178.tsv: id, he, en,
//                             bavli_form). They go through the SAME comparison of sources and the same search of a Gemara
//                             sentence for every meaning, but nothing is added to the Core or to the app until every check
//                             is finished (then one single batch, owner's rule):
//                               - every input and output is in PRIVATE_DIR/results/additions (nothing in public/data);
//                               - ids are "add:w001"… (never a Core number 1–500);
//                               - bavli_form (vowels as found in the Bavli) is the form searched in the text, `he` stays
//                                 the listed form shown in prompts and results;
//                               - a spend cap (CAP_USD, default $130, shared by the scripts of one workflow run through
//                                 SPEND_FILE) stops a run cleanly; what is done is saved and the cache makes a re-run free
//                                 up to where it stopped.
//   DRY_RUN=1                 no API call: each stage prints what it would do and an estimated cost, then stops.
import fs from 'node:fs';
import path from 'node:path';
import { normWord } from '../src/lib/hebrew';

const LIST = (process.env.WORDLIST || 'core').trim() || 'core';
if (LIST !== 'core' && LIST !== 'additions') throw new Error(`WORDLIST must be "core" or "additions" (got "${LIST}")`);
export const ADDITIONS = LIST === 'additions';
export const DRY_RUN = process.env.DRY_RUN === '1';

/** a word of the list being worked on; for the additions `n` is "add:w001" and `search` the Bavli form */
export type ListWord = { n: number | string; he: string; en: string; fr: string; search: string; id?: string };

/** results folder of the list: PRIVATE_DIR/results (Core, unchanged) or PRIVATE_DIR/results/additions */
// RESULTS_SUB (17 Dec, Handoff step 6): another list run through the additions' path — e.g. "options" = the new senses
// found by the All places matching (PRIVATE_DIR/options/new-senses.tsv as ADDITIONS_FILE), results in results/options
export const RESULTS_SUB = (process.env.RESULTS_SUB || 'additions').trim() || 'additions';
export const resultsDir = (priv: string) => (ADDITIONS ? path.join(priv, 'results', RESULTS_SUB) : path.join(priv, 'results'));

export const additionsFile = (priv: string) => process.env.ADDITIONS_FILE || path.join(priv, 'additions', 'candidates-178.tsv');

/** the additions, from the TSV (columns id, he, en, bavli_form; the last one may be missing) */
export function additionWords(priv: string): ListWord[] {
  const lines = fs.readFileSync(additionsFile(priv), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  const head = lines[0].split('\t').map((h) => h.trim());
  const col = (name: string) => head.indexOf(name);
  if (col('id') < 0 || col('he') < 0 || col('en') < 0) throw new Error(`${additionsFile(priv)}: columns id, he, en expected`);
  const seen = new Set<string>();
  return lines.slice(1).map((l) => {
    const c = l.split('\t');
    const id = (c[col('id')] ?? '').trim();
    const he = (c[col('he')] ?? '').trim().normalize('NFC');
    const bavli = col('bavli_form') >= 0 ? (c[col('bavli_form')] ?? '').trim().normalize('NFC') : '';
    if (!/^w\d{3}$/.test(id) || !he) throw new Error(`${additionsFile(priv)}: bad line "${l}"`);
    if (seen.has(id)) throw new Error(`${additionsFile(priv)}: ${id} twice`);
    seen.add(id);
    return { n: `add:${id}`, id, he, en: (c[col('en')] ?? '').trim(), fr: '', search: bavli || he };
  });
}

/** LEX_WORDS "a-b" (or "a"): Core numbers, or for the additions the positions w00a–w00b */
export function selectRange<T extends { n: number | string }>(words: T[], only: string): T[] {
  if (!only) return words;
  const num0 = (w: T) => (typeof w.n === 'number' ? w.n : Number(String(w.n).replace(/^add:w/, '')));
  if (only.includes(',')) { const set = new Set(only.split(',').map((x) => Number(x.trim().replace(/^w/, '')))); return words.filter((w) => set.has(num0(w))); }
  const [a, b] = only.split('-').map((x) => Number(x.replace(/^w/, '')));
  const num = (w: T) => (typeof w.n === 'number' ? w.n : Number(String(w.n).replace(/^add:w/, '')));
  return words.filter((w) => num(w) >= a && num(w) <= (b || a));
}

export const readJSON = <T,>(file: string, fallback: T): T => (fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as T) : fallback);

// ---------- spend cap (additions) ----------
// CAP_USD: the most one workflow run may spend. SPEND_FILE (set by the workflow): what the earlier scripts of the same
// run spent, so that frank_lexicon.py and lexicon-sources.ts share one cap.
export const CAP_USD = Number(process.env.CAP_USD || '130');
const SPEND_FILE = process.env.SPEND_FILE || '';
export const spentEarlier = SPEND_FILE && fs.existsSync(SPEND_FILE) ? Number(fs.readFileSync(SPEND_FILE, 'utf8').trim()) || 0 : 0;
export function saveSpend(thisScript: number) {
  if (SPEND_FILE) fs.writeFileSync(SPEND_FILE, (spentEarlier + thisScript).toFixed(4));
}
export const overCap = (thisScript: number) => spentEarlier + thisScript >= CAP_USD;

// ---------- names (additions) ----------
// Some additions mostly appear inside a person's name, where they are not the word being taught (owner, 2026-12-16).
// A light skip, by the next word, used when choosing the card's passage (scripts/lexicon.ts: name places go last) and
// the places read for another meaning (scripts/lexicon-alt.ts: name places are not read):
//   רָמֵי "he raises a contradiction"  — רָמִי בַּר חָמָא, רָמִי בַּר אַבָּא: followed by בַּר
//   בְּרֵיהּ "his son"                  — רַב אַחָא בְּרֵיהּ דְּרָבָא: followed by דְּ + a name (a patronymic in a name chain)
// The titles רַבִּי, רַב, רַבָּן and בֶּן "son of" are NOT skipped: their listed meaning is exactly their use in a name
// (the meaning sort of lexicon-sources.ts still puts real homographs in their own "other word" group).
// The Core list is never affected (ADDITIONS only), so Core results stay identical.
const NAME_NEXT: Record<string, RegExp> = {
  [normWord('רמי')]: /^בר( |$)/,
  [normWord('בריה')]: /^ד[א-ת]/,
};
/** true when the word (its letters without the prefix: `core`) is followed by the start of a name in `after` */
export function inName(core: string, after: string): boolean {
  if (!ADDITIONS) return false;
  const rx = NAME_NEXT[normWord(core).replace(/ /g, '')];
  return !!rx && rx.test(normWord(after).trim());
}

// ---------- cost estimates (DRY_RUN) ----------
const PRICE: Record<string, [number, number]> = { opus: [15, 75], sonnet: [3, 15], haiku: [1, 5] };
type StepRec = { calls: number; input: number; output: number; model: Record<string, number> };
/** average dollars per real (not cached) call of a step, from a saved run report ({steps}) */
export function perCall(steps: Record<string, StepRec> | undefined, step: string): number | null {
  const s = steps?.[step];
  if (!s || !s.calls) return null;
  let c = 0;
  const calls = Object.values(s.model).reduce((a, b) => a + b, 0) || 1;
  for (const [m, n] of Object.entries(s.model)) {
    const p = PRICE[Object.keys(PRICE).find((x) => m.includes(x)) ?? 'sonnet'];
    c += (n / calls) * (s.input * p[0] + s.output * p[1]) / 1e6;
  }
  return c / s.calls;
}
