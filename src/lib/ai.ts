// API Claude : choisit des passages, mais le code vérifie toujours que le texte
// retourné se trouve mot pour mot dans Sefaria, et le rejette sinon (voir shared.ts).
import { loadSettings } from './settings';
import { getJSON, setJSON } from './storage';
import { pageWordsPrompt, readPageWords, PageWord, verbatimIn } from './shared';
import type { Segment } from './sefaria';

export { verbatimIn };
export type { PageWord };

export async function askClaude(prompt: string, maxTokens = 4000): Promise<string> {
  const s = await loadSettings();
  if (!s.claudeKey.trim()) throw new Error('Claude API key missing (Settings)');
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
  const prompt = `Grading a Gemara Aramaic vocabulary quiz.
Aramaic word: ${aramaic}
Accepted answers: ${accepted.map((a) => `"${a}"`).join(', ')}
Student's answer (usually English, sometimes French): "${answer}"
Classify the answer:
- "exact": same meaning as one of the accepted answers (minor spelling mistakes or equivalent wording are fine);
- "close": a synonym or near meaning, related but not exact;
- "wrong": wrong or unrelated.
Reply with one word: exact, close or wrong.`;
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
