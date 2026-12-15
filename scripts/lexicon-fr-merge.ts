// Merge PRIVATE_DIR/results/lexicon-fr.json (scripts/lexicon-fr.ts) into public/data/lexicon.json: words[n].fr.
// main = French of a changed main meaning; alt/nuance = by English text; note = by the meaning's English text ('' = main);
// check = the Lexique's French did not fit its sentence (a proposal shown to reviewers, never applied by itself).
import fs from 'node:fs';
import path from 'node:path';
import { PRIVATE } from './v4';

type R = { key: string; kind: string; en: string; fr?: string; ok?: boolean; proposal?: string; why?: string };
const res = JSON.parse(fs.readFileSync(path.join(PRIVATE, 'results', 'lexicon-fr.json'), 'utf8')) as Record<string, R[]>;
const file = path.join('public', 'data', 'lexicon.json');
const lex = JSON.parse(fs.readFileSync(file, 'utf8'));
const count = { words: 0, main: 0, alt: 0, nuance: 0, note: 0, proposals: 0 };
for (const [n, items] of Object.entries(res)) {
  const w = (lex.words[n] ??= {});
  const fr: Record<string, unknown> = {};
  const put = (k: string, key: string, v?: string) => { if (v) ((fr[k] ??= {}) as Record<string, string>)[key] = v, count[k as 'alt']++; };
  for (const it of items) {
    if (it.kind === 'main' && it.fr) fr.main = it.fr, count.main++;
    else if (it.kind === 'main-check' && it.ok === false && it.proposal) fr.check = { proposal: it.proposal, ...(it.why ? { why: it.why } : {}) }, count.proposals++;
    else if (it.kind === 'alt') put('alt', it.key.slice(4), it.fr);
    else if (it.kind === 'nuance') put('nuance', it.key.slice(7), it.fr);
    else if (it.kind === 'note') put('note', it.key === 'note:main' ? '' : it.key.slice(5), it.fr);
  }
  w.fr = fr;
  count.words++;
}
lex.updated = new Date().toISOString();
fs.writeFileSync(file, JSON.stringify(lex));
console.log(count);
