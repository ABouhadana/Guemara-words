// Outils pour comparer l'araméen de Sefaria (vocalisé, avec HTML) aux mots de la liste.

const FINALS: Record<string, string> = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };

/** Signes à supprimer : voyelles, cantillation, guérech/guerchayim. */
function isMark(c: string): boolean {
  const code = c.charCodeAt(0);
  if (code >= 0x0591 && code <= 0x05c7) {
    // maqaf (05BE), paseq (05C0), sof pasouq (05C3) et nun hafukha (05C6) séparent des mots
    return !(code === 0x05be || code === 0x05c0 || code === 0x05c3 || code === 0x05c6);
  }
  return code === 0x05f3 || code === 0x05f4 || c === "'" || c === '"' || code === 0x200f || code === 0x200e;
}

function isLetter(c: string): boolean {
  const code = c.charCodeAt(0);
  return code >= 0x05d0 && code <= 0x05ea;
}

const ENTITIES: Record<string, string> = {
  '&nbsp;': ' ', '&amp;': '&', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&lt;': '<', '&gt;': '>',
  '&thinsp;': ' ', '&ndash;': '–', '&mdash;': '—', '&rsquo;': '’', '&lsquo;': '‘', '&ldquo;': '“', '&rdquo;': '”',
};

export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&[a-z]+;|&#39;/g, (e) => ENTITIES[e] ?? e);
}

/** Retire les balises HTML et les notes, garde le texte. */
export function stripHtml(html: string): string {
  return decodeEntities(
    html
      .replace(/<sup[^>]*>.*?<\/sup>\s*<i class="footnote">.*?<\/i>/g, '')
      .replace(/<i class="footnote">.*?<\/i>/g, '')
      .replace(/<br\s*\/?>/g, ' ')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

export type Normalized = { text: string; map: number[] };

/** Texte sans voyelles, lettres finales ramenées, ponctuation → espace ; `map` donne l'indice d'origine. */
export function normalize(orig: string): Normalized {
  let text = '';
  const map: number[] = [];
  for (let i = 0; i < orig.length; i++) {
    const c = orig[i];
    if (isMark(c)) continue;
    if (isLetter(c)) {
      text += FINALS[c] ?? c;
      map.push(i);
    } else if (text.length > 0 && text[text.length - 1] !== ' ') {
      text += ' ';
      map.push(i);
    }
  }
  if (text.endsWith(' ')) {
    text = text.slice(0, -1);
    map.pop();
  }
  return { text, map };
}

export function normWord(w: string): string {
  return normalize(w).text;
}

/**
 * Owner rule (17 Dec 2026), for every source: a word is searched with its exact letters first; ONLY when nothing is
 * found, it is searched again with every combination of yud and vav added or left out. Comparing the letters with
 * every י and ו removed is exactly "all combinations" (any י/ו may be present or absent anywhere).
 */
export const noYV = (s: string) => s.replace(/[יו]/g, '');
/** The yud/vav pass is only for words with 3+ letters left once yud and vav are removed: tested 18 Dec, every wrong
 *  match came from 1-2 letters (רַבִּי -> רב, בּוֹר -> בר, מִדְּ -> מיד, גּוֹי -> גלוי). */
export const yvAllowed = (term: string) => noYV(normWord(term)).replace(/ /g, '').length >= 3;
/** Regex source matching a normalized term with any yud/vav added or left out anywhere (spaces kept). */
export function yvLooseSource(normTerm: string): string {
  return normTerm
    .split(' ')
    .map((t) => {
      const core = [...noYV(t)].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      return core.length ? `[יו]*${core.join('[יו]*')}[יו]*` : '[יו]+';
    })
    .join(' ');
}
/** Spellings to try in a lookup that needs an exact word (a dictionary API): one yud/vav left out or added at each
 * place, then every yud/vav left out. Used only after the exact spelling found nothing. */
export function yvVariants(word: string, max = 60): string[] {
  const w = word.replace(/[\u0591-\u05C7]/g, '');
  const out = new Set<string>();
  for (let i = 0; i < w.length; i++) if (w[i] === 'י' || w[i] === 'ו') out.add(w.slice(0, i) + w.slice(i + 1));
  for (let i = 1; i < w.length; i++) for (const c of ['י', 'ו']) out.add(w.slice(0, i) + c + w.slice(i));
  out.add(noYV(w));
  out.delete(w);
  return [...out].filter((x) => x.length >= 2).slice(0, max);
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Construit l'expression qui retrouve un mot de la liste dans un texte normalisé.
 * Groupe 1 : préfixe toléré (ו, ד) ; groupe 2 : le mot lui-même (seule partie surlignée).
 * Un dernier élément d'une lettre (ex. « כיון ד ») est un préfixe collé au mot suivant :
 * on surligne seulement cette lettre.
 */
export function wordRegex(word: string, allowPrefix = true): RegExp {
  const tokens = normWord(word).split(' ').filter(Boolean);
  const glued = tokens.length > 1 && tokens[tokens.length - 1].length === 1;
  const body = tokens.map(escapeRe).join(' ');
  const pre = allowPrefix ? '([וד]{1,2})' : '()';
  const tail = glued ? '(?=[^ ])' : '(?= |$)';
  return new RegExp(`(?:^| )${pre}(${body})${tail}`);
}

export type Match = { start: number; end: number }; // indices dans le texte d'origine

function matchWith(origText: string, word: string, prefixed: boolean): Match | null {
  const n = normalize(origText);
  const m = wordRegex(word, prefixed).exec(n.text);
  if (!m) return null;
  const startNorm = m.index + (m[0].length - m[2].length); // après le préfixe éventuel
  const endNorm = startNorm + m[2].length; // exclusif
  const start = n.map[startNorm];
  let end = n.map[endNorm - 1] + 1;
  while (end < origText.length && isMark(origText[end])) end++;
  return { start, end };
}

/**
 * Cherche le mot dans un texte d'origine (vocalisé) : d'abord seul, puis avec un préfixe ו/ד.
 * La position renvoyée couvre exactement le mot de la liste (jamais le préfixe).
 */
export function findWord(origText: string, word: string, allowPrefix = true): Match | null {
  return matchWith(origText, word, false) ?? (allowPrefix ? matchWith(origText, word, true) : null);
}

/** Dans plusieurs segments : d'abord une occurrence seule dans n'importe quel segment, sinon avec préfixe. */
export function findInTexts(texts: string[], word: string): { index: number; match: Match } | null {
  for (const prefixed of [false, true]) {
    for (let i = 0; i < texts.length; i++) {
      const m = matchWith(texts[i], word, prefixed);
      if (m) return { index: i, match: m };
    }
  }
  return null;
}

/** Le passage araméen proposé figure-t-il tel quel (sans voyelles) dans le segment ? */
export function containsExact(origText: string, phrase: string): Match | null {
  if (!normWord(phrase)) return null;
  return findWord(origText, phrase, false);
}
