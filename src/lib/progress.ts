// Profils, progrès par mot (répétition espacée) et historique des quiz.
import { addDays, getJSON, setJSON, todayISO } from './storage';
import { DEFAULT_PAGE } from '../data/tractates';
import type { WordEntry } from './words';

export type Profile = { id: string; name: string; createdAt: string; page: { tractate: string; daf: string }; showFr?: boolean };

export type WordProgress = {
  id: string;
  kind: 'master' | 'page';
  he: string;
  meaningFr: string;
  meaningEn?: string;
  level?: 1 | 2 | 3; // page terms: importance (1 = essential)
  key?: string; // same term on other pages
  pageRef: string; // page sur laquelle la fiche a été préparée
  box: number; // 0 à 5 (Leitner)
  due: string; // date de la prochaine révision
  seen: number;
  right: number;
  close: number;
  wrong: number;
  last: string;
};

export type Answer = { id: string; answer: string; score: number; verdict: 'exact' | 'close' | 'wrong' };

export type QuizType = 'daf' | 'core';

export type QuizResult = { type?: QuizType; date: string; pageRef: string; mode: 'mcq' | 'typed'; score: number; total: number; answers: Answer[] };

export type QuizSession = {
  type: QuizType;
  date: string;
  pageRef: string;
  mode: 'mcq' | 'typed';
  entries: WordEntry[];
  options: Record<string, string[]>;
  answers: Answer[];
  lessonDone: boolean;
  finished: boolean;
};

const INTERVALS = [1, 1, 3, 7, 14, 30];

// ---------- profils ----------
export async function listProfiles(): Promise<Profile[]> {
  return (await getJSON<Profile[]>('profiles')) ?? [];
}

export async function createProfile(name: string): Promise<Profile> {
  const list = await listProfiles();
  const existing = list.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
  if (existing) return existing;
  const p: Profile = { id: String(Date.now()), name: name.trim(), createdAt: todayISO(), page: { ...DEFAULT_PAGE } };
  await setJSON('profiles', [...list, p]);
  return p;
}

export async function updateProfile(p: Profile): Promise<void> {
  const list = await listProfiles();
  await setJSON('profiles', list.map((x) => (x.id === p.id ? p : x)));
}

// ---------- progrès ----------
export async function getProgress(pid: string): Promise<Record<string, WordProgress>> {
  return (await getJSON<Record<string, WordProgress>>(`progress:${pid}`)) ?? {};
}

/** Applique le résultat d'une question : bonne réponse → intervalle plus long ; ratée ou proche → retestée demain. */
export async function recordAnswer(pid: string, entry: WordEntry, pageRef: string, score: number): Promise<void> {
  const all = await getProgress(pid);
  const today = todayISO();
  const p: WordProgress = all[entry.id] ?? {
    id: entry.id, kind: entry.kind, he: entry.he, meaningFr: entry.meaningFr, pageRef,
    box: 0, due: today, seen: 0, right: 0, close: 0, wrong: 0, last: today,
  };
  p.seen++;
  p.last = today;
  p.meaningFr = entry.meaningFr;
  p.meaningEn = entry.meaningEn;
  p.level = entry.level;
  p.key = entry.key;
  if (score >= 1) {
    p.right++;
    p.box = Math.min(p.box + 1, INTERVALS.length - 1);
    // essential terms come back sooner, secondary ones later
    const factor = p.level === 1 ? 0.6 : p.level === 3 ? 1.5 : 1;
    p.due = addDays(today, Math.max(1, Math.round(INTERVALS[p.box] * factor)));
  } else if (score > 0) {
    p.close++;
    p.box = Math.max(0, p.box - 1);
    p.due = addDays(today, 1);
  } else {
    p.wrong++;
    p.box = 0;
    p.due = addDays(today, 1);
  }
  all[entry.id] = p;
  await setJSON(`progress:${pid}`, all);
}

/** Correct spaced answers needed: 4 for essential terms, 3 normally, 2 for secondary terms. */
export const masteryBox = (level?: number) => (level === 1 ? 4 : level === 3 ? 2 : 3);
export const isMastered = (p: WordProgress) => p.box >= masteryBox(p.level);
export const isDifficult = (p: WordProgress) => !isMastered(p) && p.wrong + p.close * 0.5 >= 1;

/**
 * Choix des mots d'une catégorie : jusqu'à 3 révisions dues (les plus faibles d'abord),
 * complétées par des mots nouveaux ; s'il en manque, d'autres mots déjà vus.
 */
export function pickIds(
  candidates: string[], // mots nouveaux possibles, par ordre de priorité
  progress: Record<string, WordProgress>,
  kind: 'master' | 'page',
  n: number,
  maxReviews = 3,
): string[] {
  const today = todayISO();
  const seen = Object.values(progress).filter((p) => p.kind === kind);
  const due = seen
    .filter((p) => p.due <= today)
    .sort((a, b) => (a.level ?? 2) - (b.level ?? 2) || a.box - b.box || b.wrong - a.wrong || a.due.localeCompare(b.due))
    .map((p) => p.id);
  const fresh = candidates.filter((id) => !progress[id]);
  const out: string[] = due.slice(0, maxReviews);
  for (const id of fresh) if (out.length < n && !out.includes(id)) out.push(id);
  for (const id of due) if (out.length < n && !out.includes(id)) out.push(id);
  const later = seen.filter((p) => !out.includes(p.id)).sort((a, b) => a.box - b.box || a.due.localeCompare(b.due));
  for (const p of later) if (out.length < n) out.push(p.id);
  return out;
}

// ---------- quiz du jour et historique ----------
export async function getSession(pid: string, type: QuizType, date = todayISO()): Promise<QuizSession | null> {
  return getJSON<QuizSession>(`quiz:${pid}:${type}:${date}`);
}
export async function saveSession(pid: string, s: QuizSession): Promise<void> {
  await setJSON(`quiz:${pid}:${s.type}:${s.date}`, s);
}

export async function getHistory(pid: string): Promise<QuizResult[]> {
  return (await getJSON<QuizResult[]>(`history:${pid}`)) ?? [];
}
export async function addHistory(pid: string, r: QuizResult): Promise<void> {
  const h = await getHistory(pid);
  await setJSON(`history:${pid}`, [...h, r]);
}

/** Dimanche et lundi : choix multiples ; à partir du mardi : réponse écrite. */
export function modeForToday(d = new Date()): 'mcq' | 'typed' {
  const day = d.getDay();
  return day === 0 || day === 1 ? 'mcq' : 'typed';
}
