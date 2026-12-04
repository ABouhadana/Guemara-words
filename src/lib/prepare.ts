// Préparation du quiz quotidien : 5 mots de la liste principale + 5 mots de la page.
import { getPage } from './sefaria';
import { todayISO } from './storage';
import { getProgress, modeForToday, pickIds, Profile, QuizSession } from './progress';
import { buildMasterEntries, buildPageEntries, cachedEntry, loadPageWords, MASTER, masterId, masterOnPage, WordEntry } from './words';
import { makeOptions, shuffle } from './grading';

export const pageRefOf = (p: Profile) => `${p.page.tractate} ${p.page.daf}`;

export async function prepareQuiz(profile: Profile, onMsg: (m: string) => void): Promise<QuizSession> {
  const pageRef = pageRefOf(profile);
  onMsg(`Chargement de ${pageRef} depuis Sefaria…`);
  const page = await getPage(pageRef);
  const progress = await getProgress(profile.id);

  // --- liste principale : mots présents sur la page d'abord, puis l'ordre de la liste
  const onPage = masterOnPage(page);
  const order = [...MASTER.filter((w) => onPage.has(w.n)), ...MASTER.filter((w) => !onPage.has(w.n))].map((w) => w.n);
  const picked = pickIds(order.map(masterId), progress, 'master', 5).map((id) => Number(id.slice(2)));
  const backup = order.filter((n) => !picked.includes(n) && !progress[masterId(n)]);
  const masterEntries = await buildMasterEntries([...picked, ...backup], 5, page, onPage, onMsg);

  // --- mots de la page (hors liste principale)
  onMsg('Choix des mots de la page…');
  const pageWords = await loadPageWords(page);
  const pageIds = pickIds(pageWords.map((w) => w.id), progress, 'page', 5);
  const pageEntries: WordEntry[] = [];
  const fromThisPage = pageWords.filter((w) => pageIds.includes(w.id));
  pageEntries.push(...(await buildPageEntries(page, fromThisPage)));
  for (const id of pageIds) {
    if (pageWords.some((w) => w.id === id)) continue;
    const p = progress[id];
    const e = p && (await cachedEntry(p.pageRef, id)); // révision d'un mot d'une autre page
    if (e) pageEntries.push(e);
  }
  if (pageEntries.length < 5) {
    const extra = pageWords.filter((w) => !pageEntries.some((e) => e.id === w.id) && !progress[w.id]);
    pageEntries.push(...(await buildPageEntries(page, extra.slice(0, 5 - pageEntries.length))));
  }

  const entries = [...masterEntries, ...pageEntries.slice(0, 5)];
  if (!entries.length) throw new Error('Aucun mot n’a pu être préparé. Vérifiez la connexion et les clés API.');
  const mode = modeForToday();
  return {
    date: todayISO(),
    pageRef,
    mode,
    entries,
    options: mode === 'mcq' ? makeOptions(entries) : {},
    answers: [],
    lessonDone: false,
    finished: false,
  };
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
