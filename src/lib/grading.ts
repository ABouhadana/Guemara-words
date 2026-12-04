// Correction : exacte = 100 %, synonyme ou proche = 75 % (retesté), fausse = 0 % (retestée).
import type { WordEntry } from './words';
import { judgeAnswer } from './ai';

export function normFr(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\b(le|la|les|l|un|une|des|du|de|d|il|elle|on)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

export function acceptedAnswers(e: WordEntry): string[] {
  return [e.meaningFr, ...e.acceptedFr, ...e.acceptedEn].filter(Boolean);
}

/** Correction locale, sans réseau. */
export function localGrade(e: WordEntry, answer: string): 'exact' | 'close' | 'wrong' {
  const a = normFr(answer);
  if (!a) return 'wrong';
  const acc = acceptedAnswers(e).map(normFr).filter(Boolean);
  if (acc.includes(a)) return 'exact';
  for (const x of acc) {
    const dist = levenshtein(a, x);
    if (dist <= 1 && x.length > 3) return 'exact'; // petite faute de frappe
    if (dist / Math.max(a.length, x.length) <= 0.3) return 'close';
    const wa = new Set(a.split(' ').filter((w) => w.length > 2));
    const wx = x.split(' ').filter((w) => w.length > 2);
    if (wx.length && wx.filter((w) => wa.has(w)).length / wx.length >= 0.5) return 'close';
  }
  return 'wrong';
}

export async function gradeTyped(e: WordEntry, answer: string): Promise<{ score: number; verdict: 'exact' | 'close' | 'wrong' }> {
  let v = localGrade(e, answer);
  if (v !== 'exact' && answer.trim()) {
    const ai = await judgeAnswer(e.he, acceptedAnswers(e), answer);
    if (ai) v = ai;
  }
  return { verdict: v, score: v === 'exact' ? 1 : v === 'close' ? 0.75 : 0 };
}

/** Choix multiples : la bonne réponse et 3 autres sens du quiz, mélangés. */
export function makeOptions(entries: WordEntry[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const e of entries) {
    const others = Array.from(
      new Set(entries.filter((x) => x.id !== e.id && normFr(x.meaningFr) !== normFr(e.meaningFr)).map((x) => x.meaningFr)),
    );
    const distractors = shuffle(others).slice(0, 3);
    out[e.id] = shuffle([e.meaningFr, ...distractors]);
  }
  return out;
}

export function shuffle<T>(a: T[]): T[] {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}
