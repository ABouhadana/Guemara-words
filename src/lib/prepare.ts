// Two daily quizzes: "This daf" (words of the chosen page) and "Core vocabulary" (the Lexique 500).
// 1) page prepared in advance → no calls; 2) otherwise built live (Claude and Sefaria in parallel).
import { getPage, Page } from './sefaria';
import { todayISO } from './storage';
import { getHistory, getProgress, getSession, isMastered, Profile, QuizSession, QuizType, saveSession, WordProgress } from './progress';
import { buildPageEntries, loadPageWords, WordEntry } from './words';
import { LEXICON, isLexId, lexEntry, lexId, lexInfo, loadDecisions } from './lexicon';
import { makeOptions, shuffle } from './grading';
import { preparedMaster, preparedPage } from './prepared';
import { askFor, coreTestIds, dafResults, DafSummary, dafTestIds, ensureCycle, getStudy, modeForAsk, saveStudy, stageOf } from './study';
import { allMeanings, altTexts, partEntry } from './ask';
import { loadReviews } from './corrections';
import { dafView, validatedIndex } from './edit';

export const pageRefOf = (p: Profile) => `${p.page.tractate} ${p.page.daf}`;

/**
 * Order in which new page terms are taught: level 1 terms of every sugya first (one sugya after the other,
 * best-ranked first), then level 2, then level 3. Terms already mastered on another daf are not taught again.
 */
export function teachingOrder(entries: { id: string; level?: number; sugya?: number; rank?: number; key?: string }[], progress: Record<string, WordProgress>, pageRef: string): string[] {
  const masteredElsewhere = new Set(
    Object.values(progress).filter((p) => p.key && p.pageRef !== pageRef && isMastered(p)).map((p) => p.key!),
  );
  const fresh = entries.filter((e) => !(e.key && masteredElsewhere.has(e.key) && !progress[e.id]));
  const out: string[] = [];
  for (const level of [1, 2, 3, undefined]) {
    const group = fresh.filter((e) => e.level === level).sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
    const bySugya = new Map<number, typeof group>();
    for (const e of group) bySugya.set(e.sugya ?? 0, [...(bySugya.get(e.sugya ?? 0) ?? []), e]);
    const lists = [...bySugya.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => l);
    for (let k = 0; lists.some((l) => k < l.length); k++) for (const l of lists) if (l[k]) out.push(l[k].id);
  }
  return out;
}

function session(type: QuizType, pageRef: string, entries: WordEntry[], progress: Record<string, WordProgress>, pool: WordEntry[]): QuizSession {
  if (!entries.length) throw new Error(type === 'core' ? 'No Core word is ready yet: words are taught once they are reviewed.' : 'No words could be prepared. Check the connection and the API keys in Settings.');
  const asks = Object.fromEntries(entries.map((e) => [e.id, askFor(progress[e.id], altTexts(e))]));
  const modes = Object.fromEntries(entries.map((e) => [e.id, modeForAsk(progress[e.id], asks[e.id], altTexts(e))]));
  return {
    type,
    date: todayISO(),
    pageRef,
    mode: 'mixed',
    entries,
    lesson: entries.filter((e) => stageOf(progress[e.id]) === 'new').map((e) => e.id),
    modes,
    asks,
    options: optionsFor(entries, asks, modes, pool),
    answers: [],
    lessonDone: false,
    finished: false,
  };
}

/** Multiple choices: for the meaning asked; the word's other meanings are never offered as wrong choices. */
export function optionsFor(entries: WordEntry[], asks: Record<string, import('./study').Ask>, modes: Record<string, 'mcq' | 'typed'>, pool: WordEntry[]): Record<string, string[]> {
  const mcq = entries.filter((e) => modes[e.id] === 'mcq').map((e) => { const a = asks[e.id]; return 'check' in a ? e : partEntry(e, a.part); });
  if (!mcq.length) return {};
  const exclude = Object.fromEntries(entries.map((e) => [e.id, allMeanings(e)]));
  return makeOptions(mcq, [...entries, ...pool], exclude);
}

/**
 * Core vocabulary test (the Lexique 500): the active set (cycle rules in study.ts) and check-ups of mastered words.
 * Cards come from the Lexique and a sentence of the Bavli where the word appears (prepared once, no AI); the
 * meaning is the editor's when he changed it in the verification, else the Lexique's.
 */
async function coreQuiz(profile: Profile, pageRef: string, onMsg: (m: string) => void): Promise<QuizSession> {
  onMsg('Loading the Lexique…');
  const [info, decisions, progress, st] = await Promise.all([lexInfo(), loadDecisions(), getProgress(profile.id), getStudy(profile.id)]);
  // the old 200-word list's cycle is replaced by one of the Lexique
  if (st.cycle && st.cycle.active.some((id) => !isLexId(id))) st.cycle = undefined;
  // only the words the editor reviewed are taught (owner, 2026-12-13)
  const all = LEXICON.map((w) => lexEntry(w, info[w.n], decisions[w.n])).filter((e): e is WordEntry => !!e);
  const byId = new Map(all.map((e) => [e.id, e]));
  ensureCycle(st, progress, LEXICON.map((w) => lexId(w.n)).filter((id) => byId.has(id)));
  await saveStudy(profile.id, st);
  const entries = coreTestIds(st, progress).map((id) => byId.get(id)).filter((e): e is WordEntry => !!e);
  if (!all.length) throw new Error('No Core word is ready yet: words are taught once they are reviewed.');
  return session('core', pageRef, entries, progress, all);
}

/** Daf test: new terms in teaching order, terms in progress, and check-ups of mastered terms of this daf. */
async function dafQuiz(profile: Profile, pageRef: string, onMsg: (m: string) => void): Promise<QuizSession> {
  const [prep, global, progress, st, reviews, decisions] = await Promise.all([preparedPage(pageRef), preparedMaster(), getProgress(profile.id), getStudy(profile.id), loadReviews(), loadDecisions()]);
  // what learners see on a daf term: reviewed here, validated elsewhere, or Sefaria's meaning (not yet reviewed)
  const validated = validatedIndex(decisions, reviews);
  const view = (e: WordEntry) => dafView(e, reviews, validated);
  if (!st.dafStart[pageRef]) {
    st.dafStart[pageRef] = todayISO();
    await saveStudy(profile.id, st);
  }
  if (prep) {
    const order = teachingOrder(prep.page, progress, pageRef);
    const byId = new Map(prep.page.map((e) => [e.id, view(e)]));
    const ids = dafTestIds(st, progress, order, prep.page);
    return session('daf', pageRef, ids.map((id) => byId.get(id)).filter((e): e is WordEntry => !!e), progress, [...prep.page, ...Object.values(global)]);
  }
  onMsg(`Loading ${pageRef} from Sefaria…`);
  const page: Page = await getPage(pageRef);
  onMsg('Choosing the words on this page…');
  const picks = await loadPageWords(page);
  const order = teachingOrder(picks, progress, pageRef);
  const ids = dafTestIds(st, progress, order, picks as unknown as WordEntry[]);
  const entries = await buildPageEntries(page, picks.filter((p) => ids.includes(p.id)));
  return session('daf', pageRef, ids.map((id) => entries.find((e) => e.id === id)).filter((e): e is WordEntry => !!e).map(view), progress, Object.values(global));
}

export async function prepareQuiz(profile: Profile, type: QuizType, onMsg: (m: string) => void): Promise<QuizSession> {
  const pageRef = pageRefOf(profile);
  onMsg(`Loading ${pageRef}…`);
  return type === 'core' ? coreQuiz(profile, pageRef, onMsg) : dafQuiz(profile, pageRef, onMsg);
}

// ---------- préparation partagée et à l'avance ----------
const pending = new Map<string, Promise<QuizSession>>();

/** Une seule préparation à la fois par profil et par page : le quiz reprend celle déjà lancée. */
export function prepareQuizShared(profile: Profile, type: QuizType, onMsg: (m: string) => void): Promise<QuizSession> {
  const key = `${profile.id}|${type}|${todayISO()}|${pageRefOf(profile)}`;
  let p = pending.get(key);
  if (!p) {
    p = prepareQuiz(profile, type, onMsg).finally(() => pending.delete(key));
    pending.set(key, p);
  } else {
    onMsg('Already preparing…');
  }
  return p;
}

/** Prepares today's quizzes in the background (when a page is chosen or a profile opened). */
export async function warmUp(profile: Profile): Promise<void> {
  for (const type of ['daf', 'core'] as QuizType[]) {
    try {
      const existing = await getSession(profile.id, type);
      if (existing && (existing.answers.length || existing.pageRef === pageRefOf(profile))) continue;
      const sess = await prepareQuizShared(profile, type, () => undefined);
      const now = await getSession(profile.id, type);
      if (!now || (!now.answers.length && now.pageRef !== sess.pageRef)) await saveSession(profile.id, sess);
    } catch {
      // background: the error shows if the user opens the quiz
    }
  }
}

export function quizOrder(s: QuizSession): WordEntry[] {
  // ordre stable mais mélangé pour la session (dérivé de la date)
  const seed = s.date.split('-').join('');
  return [...s.entries].sort((a, b) => hash(a.id + seed) - hash(b.id + seed));
}

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

export { shuffle };

/** Results of a daf for the home page (terms of the prepared page, if any). */
export async function dafStatus(profile: Profile) {
  const pageRef = pageRefOf(profile);
  const [prep, progress, history, st] = await Promise.all([preparedPage(pageRef), getProgress(profile.id), getHistory(profile.id), getStudy(profile.id)]);
  const entries = prep?.page ?? Object.values(progress).filter((p) => p.pageRef === pageRef && p.kind === 'page').map((p) => ({ id: p.id, level: p.level } as WordEntry));
  return { results: dafResults(pageRef, entries, progress, history, st), study: st, ids: entries.map((e) => e.id), prepared: !!prep };
}

/** When the user leaves a daf, its results are kept in the list of dafim studied. */
export async function archiveDaf(profile: Profile): Promise<void> {
  const pageRef = pageRefOf(profile);
  const { results: r, study: st } = await dafStatus(profile);
  if (!r.tested) return;
  const summary: DafSummary = {
    pageRef, start: st.dafStart[pageRef] ?? todayISO(), end: todayISO(), tested: r.tested, mastered: r.mastered,
    total: r.total, essentialMastered: r.essentialMastered, essentialTotal: r.essentialTotal,
  };
  st.dafHistory = [...st.dafHistory.filter((d) => d.pageRef !== pageRef), summary];
  await saveStudy(profile.id, st);
}
