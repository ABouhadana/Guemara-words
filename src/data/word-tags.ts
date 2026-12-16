// Étiquettes des 200 mots de la liste principale (la liste elle-même n'est pas modifiée).
// lang : 'ar' = araméen, 'he' = hébreu, 'both' = hébreu et araméen (même mot dans les deux langues).
// src  : 'rashi' = mot propre à Rachi ; 'comm' = mot surtout employé par Rachi et Tossafot (rare dans la Guémara).
// Classement établi d'après l'usage courant ; il peut être corrigé ici à tout moment.

import { LEX_LANG } from './lex-lang';

export type Lang = 'ar' | 'he' | 'both';
export type Src = 'rashi' | 'comm';
export type WordTag = { lang: Lang; src?: Src };

const AR: number[] = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25,
  27, 28, 29, 30, 32, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50,
  51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 65, 66, 67, 68, 69, 70, 73, 75,
  76, 78, 80, 82, 83, 86, 92, 93, 94, 97, 98, 100,
  101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125,
  126, 127, 128, 131, 132, 134, 135, 136, 137, 138, 140, 141, 142, 143, 144, 146, 147, 148, 150,
  161, 162, 173, 174, 175,
  176, 177, 178, 180, 183, 184, 185, 186, 187, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200,
];
const HE: number[] = [
  33, 63, 64, 71, 72, 74, 77, 81, 87, 88, 89, 90, 91, 95, 96, 99,
  151, 152, 153, 154, 155, 156, 157, 158, 159, 160, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172,
  179, 181, 182, 188,
];
const BOTH: number[] = [26, 31, 79, 84, 85, 113, 129, 130, 133, 139, 145, 149];

const RASHI: number[] = [68]; // גרסינן
const COMM: number[] = [12, 96, 177, 181, 188, 189, 190, 191]; // קושיא, בינתיים, מסקנא, תירוץ, לשיטתו, דווקא, לאו דווקא, ממילא

export const WORD_TAGS: Record<number, WordTag> = {};
for (const n of AR) WORD_TAGS[n] = { lang: 'ar' };
for (const n of HE) WORD_TAGS[n] = { lang: 'he' };
for (const n of BOTH) WORD_TAGS[n] = { lang: 'both' };
for (const n of RASHI) WORD_TAGS[n] = { ...WORD_TAGS[n], src: 'rashi' };
for (const n of COMM) WORD_TAGS[n] = { ...WORD_TAGS[n], src: 'comm' };

/** Counts from the Sefaria export: occurrences in the Bavli and in Rashi + Tosafot; `src` set when the word is mostly a commentary word. */
export type CountedTags = Record<string, { bavli: number; comm: number; src: Src | null }>;

/** Replaces the hand-made Rashi/Tosafot labels by the counted ones. */
export function setCountedTags(t: CountedTags) {
  for (const [n, v] of Object.entries(t)) {
    const cur = WORD_TAGS[Number(n)];
    if (!cur) continue;
    WORD_TAGS[Number(n)] = v.src ? { lang: cur.lang, src: v.src } : { lang: cur.lang };
  }
}

/** Rashi/Tosafot labels of the Lexique words, counted in the Sefaria export (public/data/lex-tags.json). */
const LEX_SRC: Record<number, Src> = {};
export function setLexCountedTags(t: CountedTags) {
  for (const [n, v] of Object.entries(t)) {
    if (v.src) LEX_SRC[Number(n)] = v.src;
    else delete LEX_SRC[Number(n)];
  }
}

/** Étiquette d'une fiche (« m:12 », « lx:12 ») ; les mots de la page n'en ont pas. */
export function tagFor(id: string): WordTag | null {
  if (id.startsWith('lx:')) {
    const n = Number(id.slice(3));
    const lang = LEX_LANG[n];
    if (!lang) return null;
    return LEX_SRC[n] ? { lang, src: LEX_SRC[n] } : { lang };
  }
  if (!id.startsWith('m:')) return null;
  return WORD_TAGS[Number(id.slice(2))] ?? null;
}
