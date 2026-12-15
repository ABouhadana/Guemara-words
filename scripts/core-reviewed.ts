// The Core word list the daf runs use (owner, 2026-12-15: every finding made on the Lexique 500 carries over to dafs).
// Free (no API). From the reviewed Lexique 500:
//   - the approved meanings only: the main meaning as confirmed or changed by the reviewer, and the other meanings the
//     reviewer kept — each with its Gemara sentence (a meaning with no sentence is never taught);
//   - their French (lexicon.json words[n].fr, made in the meaning's sentence and checked; the Lexique's French for an
//     unchanged main meaning);
//   - the forms to look for on a daf: the Lexique word, the Gemara's form when the Lexique's is not in the Bavli
//     (גָּרֵיס for גָּרְסִינַן…), and the forms in which the kept meanings were found.
// Output: PRIVATE_DIR/results/core-senses-lexique.json (read by prepare.ts / v4.ts when CORE_LIST is not "mots").
import fs from 'node:fs';
import path from 'node:path';
import LEX from '../src/data/lexique-500.json';
import LEXICON from '../public/data/lexicon.json';
import REVIEWS from '../public/data/lexicon-reviews.json';
import { stripHtml } from '../src/lib/hebrew';
import { PRIVATE } from './v4';

type Ctx = { ref?: string; he?: string; hlStart?: number; hlEnd?: number; enHtml?: string };
type LexW = { n: number; he: string; en: string; fr: string };
type Fr = { main?: string; alt?: Record<string, string> };
const WORDS = (LEX as unknown as { words: LexW[] }).words;
const INFO = (LEXICON as unknown as { words: Record<string, { contexts?: Ctx[]; gemaraForm?: string; fr?: Fr }> }).words;
const REV = (REVIEWS as unknown as { words: Record<string, { status: string; meaning?: string; mainFr?: string; extras?: (Ctx & { text: string; fr?: string; form?: string })[] }> }).words;

export type CoreSense = { id: string; gloss: string; when: string; examples: string[]; fr: string };
export type CoreWord = { n: number; he: string; forms: string[]; en: string; fr: string; senses: CoreSense[]; approved: boolean };

const phrase = (c?: Ctx) => {
  if (!c?.he || c.hlStart == null || c.hlEnd == null) return '';
  return stripHtml(c.he.slice(c.hlStart, c.hlEnd)).trim();
};
const whenOf = (c?: Ctx) => (c?.ref ? `as in ${c.ref}${phrase(c) ? ` («${phrase(c)}»)` : ''}` : 'no Gemara sentence');

export function coreLexique(): Record<string, CoreWord> {
  const out: Record<string, CoreWord> = {};
  for (const w of WORDS) {
    const r = REV[w.n];
    const info = INFO[w.n] ?? {};
    const F = info.fr ?? {};
    const changed = r?.status === 'changed' && !!r.meaning;
    const en = changed ? r!.meaning! : w.en;
    const fr = changed ? r!.mainFr || F.main || '' : w.fr;
    const main = info.contexts?.[0];
    const senses: CoreSense[] = [{ id: en, gloss: en, when: whenOf(main), examples: main?.ref ? [main.ref] : [], fr }];
    for (const x of r?.extras ?? []) {
      if (!x.ref || !x.he) continue; // never a meaning without its sentence
      senses.push({ id: x.text, gloss: x.text, when: whenOf(x), examples: [x.ref], fr: x.fr || F.alt?.[x.text] || '' });
    }
    const forms = [...new Set([w.he.replace(/[?!.]/g, '').trim(), info.gemaraForm, ...(r?.extras ?? []).map((x) => x.form)].filter((x): x is string => !!x))];
    out[w.n] = { n: w.n, he: w.he, forms, en, fr, senses, approved: !!r && r.status !== 'later' };
  }
  return out;
}

if (process.argv[1]?.endsWith('core-reviewed.ts')) {
  const all = coreLexique();
  const file = path.join(PRIVATE, 'results', 'core-senses-lexique.json');
  fs.writeFileSync(file, JSON.stringify(all, null, 1));
  const v = Object.values(all);
  console.log(`${v.length} Core words · ${v.filter((x) => x.approved).length} reviewed · ${v.reduce((a, x) => a + x.senses.length, 0)} approved meanings · ${v.filter((x) => x.forms.length > 1).length} with other forms · ${v.filter((x) => !x.fr).length} without French → ${file}`);
}
