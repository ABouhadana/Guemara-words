// API Claude : choisit des passages, mais le code vérifie toujours que le texte
// retourné se trouve mot pour mot dans Sefaria, et le rejette sinon (voir shared.ts).
import { loadSettings } from './settings';
import { getJSON, setJSON } from './storage';
import { normWord } from './hebrew';
import { meaningPrompt, pageWordsPrompt, readMeanings, readPageWords, PageWord, verbatimIn } from './shared';
import type { Segment } from './sefaria';

export { verbatimIn };
export type { PageWord };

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

export type MeaningRequest = { key: string; word: string; segment: Segment; start: number; end: number };

/**
 * Sens anglais d'une occurrence précise d'un mot : passage exact de la traduction Sefaria.
 * Validé seulement s'il se trouve mot pour mot dans l'anglais du segment.
 */
export async function findMeanings(reqs: MeaningRequest[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  const todo: MeaningRequest[] = [];
  for (const r of reqs) {
    const hit = await getJSON<{ v: string | null }>(`ai:meaning2:${r.segment.ref}:${r.start}:${normWord(r.word)}`);
    if (hit) out[r.key] = hit.v;
    else todo.push(r);
  }
  if (!todo.length) return out;
  const raw = await askClaude(meaningPrompt(todo), 2000);
  const found = readMeanings(todo, raw);
  for (let i = 0; i < todo.length; i++) {
    out[todo[i].key] = found[i];
    await setJSON(`ai:meaning2:${todo[i].segment.ref}:${todo[i].start}:${normWord(todo[i].word)}`, { v: found[i] });
  }
  return out;
}

/** Mots ou expressions de la page, absents de la liste principale, vérifiés mot pour mot. */
export async function extractPageWords(pageRef: string, segments: Segment[], masterWords: string[]): Promise<PageWord[]> {
  const cacheKey = `pagewords:${pageRef}`;
  const hit = await getJSON<PageWord[]>(cacheKey);
  if (hit) return hit;
  const raw = await askClaude(pageWordsPrompt(pageRef, segments, masterWords), 6000);
  const out = readPageWords(segments, masterWords, raw);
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
