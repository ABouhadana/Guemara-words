import AsyncStorage from '@react-native-async-storage/async-storage';
// Profils, progrès par mot (répétition espacée) et historique des quiz.
import { getJSON, setJSON, todayISO } from './storage';
import { DEFAULT_PAGE } from '../data/tractates';
import type { WordEntry } from './words';
import { applyAnswer, Mode, stageOf, Stage, Verdict } from './study';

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
  box?: number; // (older progress) Leitner box
  due?: string; // (older progress)
  stage?: Stage; // new → mcq → typed → mastered
  mcqOk?: number; // correct multiple-choice answers on different days (current stage)
  typedOk?: number; // correct typed answers on different days (current stage)
  typedMiss?: number; // wrong typed answers in a row
  okDay?: string; // last day a correct answer was counted
  check?: number; // mastered: check-up step (gaps 7, 14, 30 days)
  nextCheck?: string; // mastered: next check-up
  checkTry?: number; // check-ups asked
  checkOk?: number; // check-ups answered correctly
  seen: number;
  right: number;
  close: number;
  wrong: number;
  last: string;
};

export type Answer = { id: string; answer: string; score: number; verdict: 'exact' | 'close' | 'wrong' };

export type QuizType = 'daf' | 'core';

export type QuizResult = { type?: QuizType; date: string; pageRef: string; mode: 'mcq' | 'typed' | 'mixed'; score: number; total: number; answers: Answer[] };

export type QuizSession = {
  type: QuizType;
  date: string;
  pageRef: string;
  mode: 'mcq' | 'typed' | 'mixed';
  entries: WordEntry[];
  lesson: string[]; // new words shown in the lesson (the others go straight to the test)
  modes: Record<string, Mode>; // how each word is asked
  options: Record<string, string[]>;
  answers: Answer[];
  lessonDone: boolean;
  lessonIdx?: number; // where the user was (to continue later)
  finished: boolean;
};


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

/** Erase a profile's progress, history, quiz sessions and study plan (the profile itself stays). */
export async function resetProfileData(pid: string): Promise<void> {
  const keys = (await AsyncStorage.getAllKeys()).filter(
    (k) => k === `progress:${pid}` || k === `history:${pid}` || k === `study:${pid}` || k.startsWith(`quiz:${pid}:`),
  );
  await AsyncStorage.multiRemove(keys);
}

/** Delete a profile and everything saved for it on this device. */
export async function deleteProfile(pid: string): Promise<void> {
  await resetProfileData(pid);
  const list = await listProfiles();
  await setJSON('profiles', list.filter((x) => x.id !== pid));
}

// ---------- progrès ----------
export async function getProgress(pid: string): Promise<Record<string, WordProgress>> {
  return (await getJSON<Record<string, WordProgress>>(`progress:${pid}`)) ?? {};
}

/** Records one answer and moves the word along its journey (see study.ts). */
export async function recordAnswer(
  pid: string, entry: WordEntry, pageRef: string, mode: Mode, verdict: Verdict, t: { mcq: number; typed: number },
): Promise<WordProgress> {
  const all = await getProgress(pid);
  const today = todayISO();
  const old: WordProgress = all[entry.id] ?? {
    id: entry.id, kind: entry.kind, he: entry.he, meaningFr: entry.meaningFr, pageRef,
    seen: 0, right: 0, close: 0, wrong: 0, last: today,
  };
  const p = applyAnswer(old, mode, verdict, t, today);
  p.seen = (old.seen ?? 0) + 1;
  p.last = today;
  p.meaningFr = entry.meaningFr;
  p.meaningEn = entry.meaningEn;
  p.level = entry.level;
  p.key = entry.key;
  if (verdict === 'exact') p.right++;
  else if (verdict === 'close') p.close++;
  else p.wrong++;
  all[entry.id] = p;
  await setJSON(`progress:${pid}`, all);
  return p;
}

export const isMastered = (p: WordProgress) => stageOf(p) === 'mastered';
export const isDifficult = (p: WordProgress) => !isMastered(p) && p.wrong + p.close * 0.5 >= 1;

// ---------- quiz du jour et historique ----------
export async function getSession(pid: string, type: QuizType, date = todayISO()): Promise<QuizSession | null> {
  const x = await getJSON<QuizSession>(`quiz:${pid}:${type}:${date}`);
  // a core test prepared from the old 200-word list is dropped: the core vocabulary is now the Lexique 500
  if (x && type === 'core' && !x.finished && x.entries.some((e) => !e.id.startsWith('lx:'))) return null;
  return x;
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

