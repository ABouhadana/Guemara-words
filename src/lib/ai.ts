// API Claude : choisit des passages, mais le code vérifie toujours que le texte
// retourné se trouve mot pour mot dans Sefaria, et le rejette sinon.
import { loadSettings } from './settings';
import { getJSON, setJSON } from './storage';
import { containsExact, normWord } from './hebrew';
import type { Segment } from './sefaria';

async function askClaude(prompt: string, maxTokens = 4000): Promise<string> {
  const s = await loadSettings();
  if (!s.claudeKey.trim()) throw new Error('Clé API Claude manquante (Réglages)');
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': s.claudeKey.trim(),
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: s.claudeModel.trim() || 'claude-sonnet-5-5',
      max_tokens: maxTokens,
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Claude ${res.status} ${body.slice(0, 160)}`);
  }
  const data = (await res.json()) as { content: { type: string; text?: string }[] };
  return data.content.map((c) => c.text ?? '').join('');
}

function parseJSONArray<T>(text: string): T[] {
  const a = text.indexOf('[');
  const b = text.lastIndexOf(']');
  if (a < 0 || b < a) return [];
  try {
    const v = JSON.parse(text.slice(a, b + 1));
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

const ws = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Retrouve `phrase` mot pour mot dans l'anglais de Sefaria. Renvoie le texte exact de Sefaria ou null. */
export function verbatimIn(english: string, phrase: string, ignoreCase = false): string | null {
  const e = ws(english);
  const p = ws(phrase).replace(/^[\s,.;:]+|[\s,.;:]+$/g, '');
  if (!p) return null;
  const idx = ignoreCase ? e.toLowerCase().indexOf(p.toLowerCase()) : e.indexOf(p);
  return idx < 0 ? null : e.slice(idx, idx + p.length);
}

/** Les passages en gras (traduction littérale) du segment. */
export function boldParts(enHtml: string): string[] {
  const out: string[] = [];
  const re = /<(b|strong)>(.*?)<\/\1>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(enHtml))) out.push(m[2].replace(/<[^>]+>/g, ''));
  return out;
}

export type MeaningRequest = { key: string; word: string; segment: Segment };

/**
 * Sens anglais d'un mot dans sa phrase : passage exact de la traduction Sefaria.
 * Validé seulement s'il se trouve mot pour mot dans l'anglais du segment.
 */
export async function findMeanings(reqs: MeaningRequest[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  const todo: MeaningRequest[] = [];
  for (const r of reqs) {
    const hit = await getJSON<{ v: string | null }>(`ai:meaning:${r.segment.ref}:${normWord(r.word)}`);
    if (hit) out[r.key] = hit.v;
    else todo.push(r);
  }
  if (!todo.length) return out;

  const items = todo.map((r, i) => ({
    i,
    aramaic_word: r.word,
    aramaic_sentence: r.segment.he,
    english_html: r.segment.enHtml,
  }));
  const prompt = `Tu aides un étudiant à apprendre le vocabulaire araméen de la Guémara.
Pour chaque élément ci-dessous, on te donne un mot ou une expression araméenne, la phrase araméenne où il apparaît (Talmud Bavli, Sefaria) et la traduction anglaise de Sefaria (William Davidson / Steinsaltz), où la traduction littérale est en <b>gras</b>.
Trouve les mots EXACTS de la traduction anglaise qui traduisent ce mot ou cette expression dans cette phrase. Copie-les caractère pour caractère, sans balises HTML, sans rien ajouter, reformuler ni corriger. Choisis le passage le plus court qui rend le sens du mot (en général dans le gras). Si tu ne trouves pas, mets null.
Réponds uniquement par un tableau JSON : [{"i": 0, "english": "..."}]

${JSON.stringify(items, null, 1)}`;

  const raw = await askClaude(prompt, 2000);
  const parsed = parseJSONArray<{ i: number; english: string | null }>(raw);
  for (const r of todo) out[r.key] = null;
  for (const p of parsed) {
    const r = todo[p.i];
    if (!r || typeof p.english !== 'string') continue;
    out[r.key] = verbatimIn(r.segment.en, p.english); // rejeté si absent de Sefaria
  }
  for (const r of todo) await setJSON(`ai:meaning:${r.segment.ref}:${normWord(r.word)}`, { v: out[r.key] });
  return out;
}

export type PageWord = { aramaic: string; english: string; segIndex: number };

/**
 * Mots ou expressions de la page, absents de la liste principale.
 * Chaque proposition est vérifiée : l'araméen doit être dans le segment, l'anglais mot pour mot dans Sefaria.
 */
export async function extractPageWords(
  pageRef: string,
  segments: Segment[],
  masterWords: string[],
): Promise<PageWord[]> {
  const cacheKey = `pagewords:${pageRef}`;
  const hit = await getJSON<PageWord[]>(cacheKey);
  if (hit) return hit;

  const segs = segments.map((s, i) => ({ i, aramaic: s.he, english_html: s.enHtml }));
  const prompt = `Tu prépares une leçon de vocabulaire araméen à partir d'une page du Talmud Bavli (${pageRef}, Sefaria).
Choisis 25 mots ou courtes expressions (1 à 4 mots) utiles à apprendre sur cette page.
Règles :
- Pas de noms propres (noms de Sages, de lieux).
- Exclus les mots de cette liste principale, déjà étudiés : ${masterWords.join(', ')}.
- "aramaic" : copie exacte, mot pour mot, d'un passage du champ "aramaic" du segment (tu peux omettre les voyelles).
- "english" : copie exacte, caractère pour caractère et sans balises, des mots de "english_html" de ce même segment qui traduisent ce passage (en général dans le <b>gras</b>). Ne reformule rien.
- "i" : numéro du segment.
Réponds uniquement par un tableau JSON : [{"i": 0, "aramaic": "...", "english": "..."}]

${JSON.stringify(segs)}`;

  const raw = await askClaude(prompt, 6000);
  const parsed = parseJSONArray<{ i: number; aramaic: string; english: string }>(raw);
  const masterNorm = masterWords.map(normWord);
  const out: PageWord[] = [];
  const seen = new Set<string>();
  for (const p of parsed) {
    const seg = segments[p.i];
    if (!seg || typeof p.aramaic !== 'string' || typeof p.english !== 'string') continue;
    const m = containsExact(seg.he, p.aramaic);
    const en = verbatimIn(seg.en, p.english);
    if (!m || !en) continue; // rejeté : pas mot pour mot dans Sefaria
    const n = normWord(p.aramaic);
    if (seen.has(n)) continue;
    const bare = n.replace(/^[וד]{1,2}/, '');
    if (masterNorm.some((w) => w === n || w === bare)) continue;
    seen.add(n);
    out.push({ aramaic: seg.he.slice(m.start, m.end), english: en, segIndex: p.i });
  }
  await setJSON(cacheKey, out);
  return out;
}

/** Jugement d'une réponse écrite : exacte, proche (synonyme) ou fausse. */
export async function judgeAnswer(
  aramaic: string,
  accepted: string[],
  answer: string,
): Promise<'exact' | 'close' | 'wrong' | null> {
  const s = await loadSettings();
  if (!s.claudeKey.trim()) return null;
  const prompt = `Correction d'un quiz de vocabulaire araméen (Guémara).
Mot araméen : ${aramaic}
Réponses acceptées : ${accepted.map((a) => `« ${a} »`).join(', ')}
Réponse de l'élève (en français) : « ${answer} »
Classe la réponse :
- "exact" : même sens que l'une des réponses acceptées (fautes d'orthographe mineures ou formulation équivalente acceptées) ;
- "close" : synonyme ou mot proche, sens voisin mais pas exact ;
- "wrong" : faux ou sans rapport.
Réponds par un seul mot : exact, close ou wrong.`;
  try {
    const raw = (await askClaude(prompt, 10)).toLowerCase();
    if (raw.includes('exact')) return 'exact';
    if (raw.includes('close')) return 'close';
    if (raw.includes('wrong')) return 'wrong';
  } catch {
    return null;
  }
  return null;
}
