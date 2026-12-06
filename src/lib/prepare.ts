// Préparation du quiz quotidien : 5 mots de la liste principale + 5 mots de la page.
// 1) page préparée à l'avance → aucun appel ; 2) sinon calcul en direct (Claude et Sefaria en parallèle).
import { getPage, Page } from './sefaria';
import { todayISO } from './storage';
import { getProgress, getSession, modeForToday, pickIds, Profile, QuizSession, saveSession, WordProgress } from './progress';
import { buildMasterEntries, buildPageEntries, cachedEntry, loadPageWords, MASTER, masterId, masterOnPage, WordEntry } from './words';
import { makeOptions, shuffle } from './grading';
import { preparedMaster, preparedPage, PreparedPage } from './prepared';
import { loadSettings, translatorReady } from './settings';

export const pageRefOf = (p: Profile) => `${p.page.tractate} ${p.page.daf}`;

/** Fiche d'un mot vu sur une autre page (révision). */
async function reviewEntry(p: WordProgress | undefined, id: string): Promise<WordEntry | null> {
  if (!p) return null;
  return (await cachedEntry(p.pageRef, id)) ?? (await preparedPage(p.pageRef))?.page.find((e) => e.id === id) ?? null;
}

function finish(pageRef: string, entries: WordEntry[]): QuizSession {
  if (!entries.length) throw new Error('Aucun mot n’a pu être préparé. Vérifiez la connexion et les clés API.');
  const mode = modeForToday();
  return { date: todayISO(), pageRef, mode, entries, options: mode === 'mcq' ? makeOptions(entries) : {}, answers: [], lessonDone: false, finished: false };
}

/** Quiz à partir d'une page préparée à l'avance : aucun appel à Sefaria, Claude ni Google. */
async function fromPrepared(pageRef: string, prep: PreparedPage, global: Record<string, WordEntry>, progress: Record<string, WordProgress>): Promise<QuizSession> {
  const onPage = new Map(prep.master.map((e) => [e.id, e]));
  const anyMaster = (id: string) => onPage.get(id) ?? global[id.slice(2)] ?? null;
  const order = [...prep.master.map((e) => e.id), ...MASTER.map((w) => masterId(w.n)).filter((id) => !onPage.has(id))];
  const masterEntries: WordEntry[] = [];
  for (const id of [...pickIds(order, progress, 'master', 5), ...order.filter((id) => !progress[id])]) {
    if (masterEntries.length >= 5) break;
    const e = anyMaster(id);
    if (e && !masterEntries.some((x) => x.id === e.id)) masterEntries.push(e);
  }

  const here = new Map(prep.page.map((e) => [e.id, e]));
  const pageEntries: WordEntry[] = [];
  for (const id of pickIds(prep.page.map((e) => e.id), progress, 'page', 5)) {
    const e = here.get(id) ?? (await reviewEntry(progress[id], id));
    if (e) pageEntries.push(e);
  }
  for (const e of prep.page) if (pageEntries.length < 5 && !pageEntries.some((x) => x.id === e.id)) pageEntries.push(e);
  return finish(pageRef, [...masterEntries, ...pageEntries.slice(0, 5)]);
}

/** Calcul en direct : la page vient de Sefaria ; Claude choisit les mots de la page pendant les recherches Sefaria. */
async function live(page: Page, global: Record<string, WordEntry>, progress: Record<string, WordProgress>, onMsg: (m: string) => void): Promise<QuizSession> {
  const pageWordsP = loadPageWords(page); // en parallèle (Claude), pas soumis à la pause Sefaria
  pageWordsP.catch(() => undefined);

  const onPageMap = masterOnPage(page);
  const order = [...MASTER.filter((w) => onPageMap.has(w.n)), ...MASTER.filter((w) => !onPageMap.has(w.n))].map((w) => w.n);
  const picked = pickIds(order.map(masterId), progress, 'master', 5).map((id) => Number(id.slice(2)));
  const backup = order.filter((n) => !picked.includes(n) && !progress[masterId(n)]);
  const masterEntries = await buildMasterEntries([...picked, ...backup], 5, page, onPageMap, onMsg, global);

  onMsg('Choix des mots de la page…');
  const pageWords = await pageWordsP;
  const pageIds = pickIds(pageWords.map((w) => w.id), progress, 'page', 5);
  const pageEntries: WordEntry[] = [...(await buildPageEntries(page, pageWords.filter((w) => pageIds.includes(w.id))))];
  for (const id of pageIds) {
    if (pageWords.some((w) => w.id === id)) continue;
    const e = await reviewEntry(progress[id], id);
    if (e) pageEntries.push(e);
  }
  if (pageEntries.length < 5) {
    const extra = pageWords.filter((w) => !pageEntries.some((e) => e.id === w.id) && !progress[w.id]);
    pageEntries.push(...(await buildPageEntries(page, extra.slice(0, 5 - pageEntries.length))));
  }
  return finish(page.ref, [...masterEntries, ...pageEntries.slice(0, 5)]);
}

export async function prepareQuiz(profile: Profile, onMsg: (m: string) => void): Promise<QuizSession> {
  const pageRef = pageRefOf(profile);
  onMsg(`Chargement de ${pageRef}…`);
  const [prep, global, progress] = await Promise.all([preparedPage(pageRef), preparedMaster(), getProgress(profile.id)]);
  if (prep) return fromPrepared(pageRef, prep, global, progress);
  onMsg(`Chargement de ${pageRef} depuis Sefaria…`);
  return live(await getPage(pageRef), global, progress, onMsg);
}

// ---------- préparation partagée et à l'avance ----------
const pending = new Map<string, Promise<QuizSession>>();

/** Une seule préparation à la fois par profil et par page : le quiz reprend celle déjà lancée. */
export function prepareQuizShared(profile: Profile, onMsg: (m: string) => void): Promise<QuizSession> {
  const key = `${profile.id}|${todayISO()}|${pageRefOf(profile)}`;
  let p = pending.get(key);
  if (!p) {
    p = prepareQuiz(profile, onMsg).finally(() => pending.delete(key));
    pending.set(key, p);
  } else {
    onMsg('Préparation déjà en cours…');
  }
  return p;
}

/** Lance la préparation du quiz du jour en arrière-plan (au choix d'une page, à l'ouverture de l'accueil). */
export async function warmUp(profile: Profile): Promise<void> {
  try {
    const st = await loadSettings();
    if (!st.claudeKey.trim() || !translatorReady(st)) return;
    const existing = await getSession(profile.id);
    if (existing && (existing.answers.length || existing.pageRef === pageRefOf(profile))) return;
    const sess = await prepareQuizShared(profile, () => undefined);
    const now = await getSession(profile.id);
    if (!now || (!now.answers.length && now.pageRef !== sess.pageRef)) await saveSession(profile.id, sess);
  } catch {
    // en arrière-plan : l'erreur s'affichera si l'utilisateur ouvre le quiz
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
