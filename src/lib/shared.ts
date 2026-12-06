// Logique commune à l'app et au script de préparation (aucune dépendance React Native).
import { containsExact, normWord } from './hebrew';

export type Seg = { ref: string; he: string; enHtml: string; en: string };

const ws = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Retrouve `phrase` mot pour mot dans l'anglais de Sefaria. Renvoie le texte exact de Sefaria ou null. */
export function verbatimIn(english: string, phrase: string, ignoreCase = false): string | null {
  const e = ws(english);
  const p = ws(phrase).replace(/^[\s,.;:]+|[\s,.;:]+$/g, '');
  if (!p) return null;
  const idx = ignoreCase ? e.toLowerCase().indexOf(p.toLowerCase()) : e.indexOf(p);
  return idx < 0 ? null : e.slice(idx, idx + p.length);
}

/** Lit le tableau JSON de la réponse ; si un élément est mal formé, on garde les autres. */
export function parseJSONArray<T>(text: string): T[] {
  const a = text.indexOf('[');
  const b = text.lastIndexOf(']');
  if (a >= 0 && b > a) {
    try {
      const v = JSON.parse(text.slice(a, b + 1));
      if (Array.isArray(v)) return v;
    } catch {
      // on passe à la lecture élément par élément
    }
  }
  const out: T[] = [];
  for (const m of text.match(/\{[^{}]*\}/g) ?? []) {
    try {
      out.push(JSON.parse(m) as T);
    } catch {
      // élément illisible : ignoré
    }
  }
  return out;
}

/** Une occurrence précise : `start`/`end` délimitent le mot surligné dans `segment.he`. */
export type MeaningItem = { word: string; segment: Seg; start: number; end: number };

/** Phrase araméenne où l'occurrence voulue est entourée de ⟦ ⟧. */
export function markOccurrence(he: string, start: number, end: number): string {
  return `${he.slice(0, start)}⟦${he.slice(start, end)}⟧${he.slice(end)}`;
}

export function meaningPrompt(items: MeaningItem[]): string {
  const data = items.map((r, i) => ({
    i,
    aramaic_expression: r.segment.he.slice(r.start, r.end),
    aramaic_sentence: markOccurrence(r.segment.he, r.start, r.end),
    english_html: r.segment.enHtml,
  }));
  return `Tu aides un étudiant à apprendre le vocabulaire araméen de la Guémara.
Pour chaque élément, la phrase araméenne (Talmud Bavli, Sefaria) contient une expression entourée de ⟦ ⟧. La traduction anglaise de Sefaria (William Davidson / Steinsaltz) est donnée avec la traduction littérale en <b>gras</b>.
Trouve dans l'anglais les mots EXACTS qui traduisent CETTE occurrence entourée de ⟦ ⟧, et rien d'autre :
- seulement les mots qui rendent l'expression elle-même : pas de nom propre, pas de mot voisin, pas de complément, pas de sujet ajouté (pour « אמר » dans « אמר רב נחמן », réponds « said », pas « Rav Naḥman said ») ;
- si la même expression apparaît ailleurs dans la phrase, ignore les autres occurrences ;
- copie caractère pour caractère, sans balises HTML, sans reformuler ni corriger ;
- si l'anglais ne contient aucun mot qui traduit précisément cette occurrence, mets null.
Réponds uniquement par un tableau JSON : [{"i": 0, "english": "..."}]

${JSON.stringify(data, null, 1)}`;
}

/** Un sens trop long pour l'expression n'est pas une traduction de l'expression seule. */
export function plausibleLength(aramaic: string, english: string): boolean {
  const ar = normWord(aramaic).split(' ').filter(Boolean).length || 1;
  const en = english.split(/\s+/).filter(Boolean).length;
  return en <= Math.max(4, 3 * ar + 1);
}

/** Sens validés : mot pour mot dans l'anglais de Sefaria et de longueur plausible pour l'expression. */
export function readMeanings(items: MeaningItem[], raw: string): (string | null)[] {
  const out: (string | null)[] = items.map(() => null);
  for (const p of parseJSONArray<{ i: number; english: string | null }>(raw)) {
    const r = items[p.i];
    if (!r || typeof p.english !== 'string') continue;
    const v = verbatimIn(r.segment.en, p.english);
    if (v && plausibleLength(r.segment.he.slice(r.start, r.end), v)) out[p.i] = v;
  }
  return out;
}

export function pageWordsPrompt(pageRef: string, segments: Seg[], masterWords: string[]): string {
  const segs = segments.map((s, i) => ({ i, aramaic: s.he, english_html: s.enHtml }));
  return `Tu prépares une leçon de vocabulaire araméen à partir d'une page du Talmud Bavli (${pageRef}, Sefaria).
Choisis 25 mots ou courtes expressions (1 à 4 mots) utiles à apprendre sur cette page.
Règles :
- Pas de noms propres (noms de Sages, de lieux).
- Exclus les mots de cette liste principale, déjà étudiés : ${masterWords.join(', ')}.
- "aramaic" : copie exacte, mot pour mot, d'un passage du champ "aramaic" du segment (tu peux omettre les voyelles).
- "english" : copie exacte, caractère pour caractère et sans balises, des mots de "english_html" de ce même segment qui traduisent ce passage (en général dans le <b>gras</b>). Ne reformule rien.
- "i" : numéro du segment.
Réponds uniquement par un tableau JSON : [{"i": 0, "aramaic": "...", "english": "..."}]

${JSON.stringify(segs)}`;
}

export type PageWord = { aramaic: string; english: string; segIndex: number };

/** Garde seulement les propositions vérifiées mot pour mot dans Sefaria et absentes de la liste principale. */
export function readPageWords(segments: Seg[], masterWords: string[], raw: string): PageWord[] {
  const masterNorm = masterWords.map(normWord);
  const out: PageWord[] = [];
  const seen = new Set<string>();
  for (const p of parseJSONArray<{ i: number; aramaic: string; english: string }>(raw)) {
    const seg = segments[p.i];
    if (!seg || typeof p.aramaic !== 'string' || typeof p.english !== 'string') continue;
    const m = containsExact(seg.he, p.aramaic);
    const en = verbatimIn(seg.en, p.english);
    if (!m || !en) continue;
    const n = normWord(p.aramaic);
    if (seen.has(n)) continue;
    const bare = n.replace(/^[וד]{1,2}/, '');
    if (masterNorm.some((w) => w === n || w === bare)) continue;
    seen.add(n);
    out.push({ aramaic: seg.he.slice(m.start, m.end), english: en, segIndex: p.i });
  }
  return out;
}

/** « Il demande / veut » → [« Il demande », « veut »] ; retire « ? », « … ». */
export function variants(s: string): string[] {
  return s
    .split('/')
    .map((x) => x.replace(/[?…]|\.\.\./g, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

export const pageWordId = (pageRef: string, aramaic: string) => `p:${pageRef}:${normWord(aramaic)}`;
export const masterId = (n: number) => `m:${n}`;

/** Adresse publique des pages préparées à l'avance (servies par GitHub Pages). */
export const PREPARED_BASE = 'https://abouhadana.github.io/Guemara-words/data';
export const preparedPath = (tractate: string, daf: string) => `${tractate.replace(/ /g, '_')}/${daf}.json`;
