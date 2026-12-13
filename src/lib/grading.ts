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
    .replace(/\b(le|la|les|l|un|une|des|du|de|d|il|elle|on|the|a|an)\b/g, ' ')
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
  // English first; French answers are accepted too.
  return [e.meaningEn, ...e.acceptedEn, e.meaningFr, ...e.acceptedFr].filter(Boolean);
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

/** The answer is the word's usual meaning elsewhere, not its meaning in this sentence. */
export function isUsualMeaning(e: WordEntry, answer: string): boolean {
  if (!e.alsoEn || e.corrected) return false;
  const a = normFr(answer);
  const x = normFr(e.alsoEn);
  return !!a && !!x && (a === x || levenshtein(a, x) <= Math.max(1, x.length * 0.15));
}

/** For a card with 2 possible meanings: the other one than the meaning given in the answer. */
export function otherMeaning(e: WordEntry, answer: string): string | null {
  if (!e.altEn || e.corrected || !e.warn?.includes('two')) return null;
  const a = normFr(answer);
  const alt = normFr(e.altEn);
  const gaveAlt = !!a && (a === alt || levenshtein(a, alt) <= Math.max(1, alt.length * 0.2));
  return gaveAlt ? e.meaningEn : e.altEn;
}

export async function gradeTyped(e: WordEntry, answer: string): Promise<{ score: number; verdict: 'exact' | 'close' | 'wrong' }> {
  let v = localGrade(e, answer);
  // the usual meaning elsewhere, when this sentence means something else: close (neither advances nor resets)
  if (v !== 'exact' && isUsualMeaning(e, answer)) return { verdict: 'close', score: 0.75 };
  if (v !== 'exact' && answer.trim()) {
    const ai = await judgeAnswer(e.he, acceptedAnswers(e), answer);
    if (ai) v = ai;
  }
  return { verdict: v, score: v === 'exact' ? 1 : v === 'close' ? 0.75 : 0 };
}

/**
 * Choix multiples : 3 mauvaises réponses qui ressemblent à la bonne
 * (même sorte de mot, longueur proche), prises parmi les mots du quiz et ceux des pages préparées.
 */
export function makeOptions(entries: WordEntry[], pool: WordEntry[] = [], exclude: Record<string, string[]> = {}): Record<string, string[]> {
  const words = (t: string) => t.trim().split(/\s+/).length;
  const all = [...entries, ...pool].filter((x) => x.meaningEn && x.meaningEn.length <= 80);
  const out: Record<string, string[]> = {};
  for (const e of entries) {
    const right = normFr(e.meaningEn);
    const seen = new Set<string>([right]);
    const scored: { t: string; score: number }[] = [];
    for (const x of all) {
      const n = normFr(x.meaningEn);
      if (!n || seen.has(n) || x.id === e.id) continue;
      // never the word's other meaning (usual elsewhere, or second possible meaning) as a wrong option
      if ([e.alsoEn, e.altEn, ...(exclude[e.id] ?? [])].some((o) => o && normFr(o) === n)) continue;
      // trop proche de la bonne réponse (ex. « peut-être » / « peut être ») → ambigu, écarté
      if (levenshtein(n, right) <= Math.max(2, right.length * 0.25)) continue;
      seen.add(n);
      const score =
        Math.abs(words(x.meaningEn) - words(e.meaningEn)) * 3 +
        Math.abs(x.meaningEn.length - e.meaningEn.length) / 4 +
        (x.kind === e.kind ? 0 : 4) +
        Math.random() * 2; // un peu de hasard pour varier
      scored.push({ t: x.meaningEn, score });
    }
    const distractors = scored.sort((a, b) => a.score - b.score).slice(0, 3).map((x) => x.t);
    out[e.id] = shuffle([e.meaningEn, ...distractors]);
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
