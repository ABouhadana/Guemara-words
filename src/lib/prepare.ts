// Two daily quizzes: "This daf" (words of the chosen page) and "Core vocabulary" (the 200-word list).
// 1) page prepared in advance → no calls; 2) otherwise built live (Claude and Sefaria in parallel).
import { getPage, Page } from './sefaria';
import { todayISO } from './storage';
import { getProgress, getSession, isMastered, modeForToday, pickIds, Profile, QuizSession, QuizType, saveSession, WordProgress } from './progress';
import { buildMasterEntries, buildPageEntries, cachedEntry, loadPageWords, MASTER, masterId, masterOnPage, WordEntry } from './words';
import { makeOptions, shuffle } from './grading';
import { preparedMaster, preparedPage, PreparedPage } from './prepared';

export const pageRefOf = (p: Profile) => `${p.page.tractate} ${p.page.daf}`;
export const QUIZ_SIZE = 10;

/** Card of a word seen on another page (review). */
async function reviewEntry(p: WordProgress | undefined, id: string): Promise<WordEntry | null> {
  if (!p) return null;
  return (await cachedEntry(p.pageRef, id)) ?? (await preparedPage(p.pageRef))?.page.find((e) => e.id === id) ?? null;
}

/** Progress restricted to the words met on one page (the daf quiz only reviews that page). */
const onlyPage = (progress: Record<string, WordProgress>, pageRef: string) =>
  Object.fromEntries(Object.entries(progress).filter(([, p]) => p.pageRef === pageRef));

/**
 * Order in which new page terms are taught: level 1 terms of every sugya first (one sugya after the other,
 * best-ranked first), then level 2, then level 3. Terms already mastered on another daf are not taught again.
 */
function teachingOrder(entries: WordEntry[], progress: Record<string, WordProgress>, pageRef: string): string[] {
  const masteredElsewhere = new Set(
    Object.values(progress).filter((p) => p.key && p.pageRef !== pageRef && isMastered(p)).map((p) => p.key!),
  );
  const fresh = entries.filter((e) => !(e.key && masteredElsewhere.has(e.key)));
  const out: string[] = [];
  for (const level of [1, 2, 3, undefined]) {
    const group = fresh.filter((e) => e.level === level).sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
    const bySugya = new Map<number, WordEntry[]>();
    for (const e of group) bySugya.set(e.sugya ?? 0, [...(bySugya.get(e.sugya ?? 0) ?? []), e]);
    const lists = [...bySugya.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => l);
    for (let k = 0; lists.some((l) => k < l.length); k++) for (const l of lists) if (l[k]) out.push(l[k].id);
  }
  return out;
}

function finish(type: QuizType, pageRef: string, entries: WordEntry[], pool: WordEntry[] = []): QuizSession {
  if (!entries.length) throw new Error('No words could be prepared. Check the connection and the API keys in Settings.');
  const mode = modeForToday();
  return { type, date: todayISO(), pageRef, mode, entries, options: mode === 'mcq' ? makeOptions(entries, pool) : {}, answers: [], lessonDone: false, finished: false };
}

function addUnique(list: WordEntry[], e: WordEntry | null | undefined, max = QUIZ_SIZE) {
  if (e && list.length < max && !list.some((x) => x.id === e.id)) list.push(e);
}

/** Quiz from a page prepared in advance: no call to Sefaria, Claude or Google. */
async function fromPrepared(type: QuizType, pageRef: string, prep: PreparedPage, global: Record<string, WordEntry>, progress: Record<string, WordProgress>): Promise<QuizSession> {
  const pool = [...prep.master, ...prep.page, ...Object.values(global)];
  const onPage = new Map(prep.master.map((e) => [e.id, e]));
  const out: WordEntry[] = [];
  if (type === 'core') {
    // the 200 words: due reviews first, then new words, preferring those on the current page
    const anyMaster = (id: string) => onPage.get(id) ?? global[id.slice(2)] ?? null;
    const order = [...prep.master.map((e) => e.id), ...MASTER.map((w) => masterId(w.n)).filter((id) => !onPage.has(id))];
    for (const id of [...pickIds(order, progress, 'master', QUIZ_SIZE), ...order.filter((id) => !progress[id])]) addUnique(out, anyMaster(id));
  } else {
    // this daf: its own expressions, then the core words that appear on it
    const here = new Map(prep.page.map((e) => [e.id, e]));
    const order = teachingOrder(prep.page, progress, pageRef);
    for (const id of pickIds(order, onlyPage(progress, pageRef), 'page', QUIZ_SIZE)) addUnique(out, here.get(id));
    for (const id of order) addUnique(out, here.get(id));
    for (const e of prep.master) addUnique(out, e);
  }
  return finish(type, pageRef, out, pool);
}

/** Live: the page comes from Sefaria; Claude chooses the page words while Sefaria is searched. */
async function live(type: QuizType, page: Page, global: Record<string, WordEntry>, progress: Record<string, WordProgress>, onMsg: (m: string) => void): Promise<QuizSession> {
  const onPageMap = masterOnPage(page);
  const order = [...MASTER.filter((w) => onPageMap.has(w.n)), ...MASTER.filter((w) => !onPageMap.has(w.n))].map((w) => w.n);
  if (type === 'core') {
    const picked = pickIds(order.map(masterId), progress, 'master', QUIZ_SIZE).map((id) => Number(id.slice(2)));
    const backup = order.filter((n) => !picked.includes(n) && !progress[masterId(n)]);
    return finish(type, page.ref, await buildMasterEntries([...picked, ...backup], QUIZ_SIZE, page, onPageMap, onMsg, global), Object.values(global));
  }
  onMsg('Choosing the words on this page…');
  const pageWords = await loadPageWords(page);
  const ids = pickIds(pageWords.map((w) => w.id), onlyPage(progress, page.ref), 'page', QUIZ_SIZE);
  const out: WordEntry[] = [...(await buildPageEntries(page, pageWords.filter((w) => ids.includes(w.id))))];
  for (const id of ids) if (!pageWords.some((w) => w.id === id)) addUnique(out, await reviewEntry(progress[id], id));
  if (out.length < QUIZ_SIZE) {
    const extra = pageWords.filter((w) => !out.some((e) => e.id === w.id));
    out.push(...(await buildPageEntries(page, extra.slice(0, QUIZ_SIZE - out.length))));
  }
  if (out.length < QUIZ_SIZE) {
    const onPage = order.filter((n) => onPageMap.has(n));
    out.push(...(await buildMasterEntries(onPage, QUIZ_SIZE - out.length, page, onPageMap, onMsg, global)));
  }
  return finish(type, page.ref, out, Object.values(global));
}

export async function prepareQuiz(profile: Profile, type: QuizType, onMsg: (m: string) => void): Promise<QuizSession> {
  const pageRef = pageRefOf(profile);
  onMsg(`Loading ${pageRef}…`);
  const [prep, global, progress] = await Promise.all([preparedPage(pageRef), preparedMaster(), getProgress(profile.id)]);
  if (prep) return fromPrepared(type, pageRef, prep, global, progress);
  onMsg(`Loading ${pageRef} from Sefaria…`);
  return live(type, await getPage(pageRef), global, progress, onMsg);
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
