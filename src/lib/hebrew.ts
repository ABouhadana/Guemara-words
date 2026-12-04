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

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Construit l'expression qui retrouve un mot de la liste dans un texte normalisé.
 * Préfixes tolérés : ו et ד (« ואמר », « דאמר »). Un dernier élément d'une lettre
 * (ex. « כיון ד ») est un préfixe collé au mot suivant.
 */
export function wordRegex(word: string, allowPrefix = true): RegExp {
  const tokens = normWord(word).split(' ').filter(Boolean);
  const parts = tokens.map((t, i) => {
    if (i === tokens.length - 1 && t.length === 1 && tokens.length > 1) return `${escapeRe(t)}[^ ]+`;
    return escapeRe(t);
  });
  const prefix = allowPrefix ? '(?:[וד]{0,2})' : '';
  return new RegExp(`(?:^| )(${prefix}${parts.join(' ')})(?= |$)`);
}

export type Match = { start: number; end: number }; // indices dans le texte d'origine

/** Cherche le mot dans un texte d'origine (vocalisé). Renvoie la position à surligner. */
export function findWord(origText: string, word: string, allowPrefix = true): Match | null {
  const n = normalize(origText);
  const m = wordRegex(word, allowPrefix).exec(n.text);
  if (!m) return null;
  const startNorm = m.index + (m[0].length - m[1].length);
  const endNorm = startNorm + m[1].length; // exclusif
  const start = n.map[startNorm];
  let end = n.map[endNorm - 1] + 1;
  while (end < origText.length && isMark(origText[end])) end++;
  return { start, end };
}

/** Le passage araméen proposé figure-t-il tel quel (sans voyelles) dans le segment ? */
export function containsExact(origText: string, phrase: string): Match | null {
  if (!normWord(phrase)) return null;
  return findWord(origText, phrase, false);
}
