// Rashi/Tosafot labels of the 500 Lexique words, counted in Sefaria's export (Bavli vs. Rashi + Tosafot), with the
// same rule as the old list's labels (scripts/corpus.ts → commentaryTag). Writes public/data/lex-tags.json.
// Run by .github/workflows/lex-tags.yml (the export is downloaded there).
import fs from 'node:fs';
import { loadCorpus, commentaryTag } from './corpus';
import LEX from '../src/data/lexique-500.json';

type W = { n: number; he: string };
const INFO = JSON.parse(fs.readFileSync('public/data/lexicon.json', 'utf8')).words as Record<string, { gemaraForm?: string }>;

(async () => {
  const c = await loadCorpus((m) => console.log(m));
  const out: Record<string, { bavli: number; comm: number; src: 'rashi' | 'comm' | null }> = {};
  for (const w of (LEX as { words: W[] }).words) {
    const term = INFO[w.n]?.gemaraForm || w.he.replace(/[?!.]/g, '').trim();
    out[w.n] = commentaryTag(c, term);
  }
  fs.writeFileSync('public/data/lex-tags.json', JSON.stringify(out));
  const tagged = Object.entries(out).filter(([, v]) => v.src);
  console.log(`${tagged.length} Lexique words mostly used by Rashi / Tosafot:`, tagged.map(([n, v]) => `${n}:${v.src}`).join(' '));
})();
