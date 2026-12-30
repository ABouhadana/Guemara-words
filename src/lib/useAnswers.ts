// One store for the general questions, the proposed words and their answers, shared by the reviewer's first page and its screens.
import { useEffect, useState } from 'react';
import { Answer, Answers, GeneralData, ProposedWord, keepAnswers, loadAnswers, loadGeneral, loadProposed, mergeAnswers, saveAnswers } from './general';

export type SaveState = 'saved' | 'saving' | 'waiting' | 'error';
type Store = { data: GeneralData | null; words: ProposedWord[] | null; answers: Answers; state: SaveState; error: string; ready: boolean };
let store: Store = { data: null, words: null, answers: { general: {}, words: {} }, state: 'saved', error: '', ready: false };
let loading: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let busy = false;
const subs = new Set<(s: Store) => void>();
const put = (x: Partial<Store>) => { store = { ...store, ...x }; subs.forEach((f) => f(store)); };

export function reloadReview(again = false): Promise<void> {
  if (again) loading = null;
  loading ??= (async () => {
    try {
      const [data, words, answers] = await Promise.all([loadGeneral(), loadProposed(), loadAnswers()]);
      put({ data, words, answers: mergeAnswers(store.answers, answers), ready: true, error: data && words ? '' : 'The questions are not ready yet.' });
      flush(); // answers given while the connection was missing
    } catch (e) {
      put({ ready: true, error: (e as Error).message });
      loading = null; // "Try again" starts over
    }
  })();
  return loading;
}

/** Saves now (when the reviewer leaves the screen or presses Confirm); also called a few seconds after the last answer. */
export async function flush(): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null; }
  if (busy) { timer = setTimeout(flush, 1500); return; }
  const mine = store.answers;
  if (!Object.keys(mine.general).length && !Object.keys(mine.words).length) return;
  busy = true;
  put({ state: 'saving' });
  try {
    const all = await saveAnswers(mine);
    const changed = store.answers !== mine; // he went on answering during the save
    put({ answers: mergeAnswers(all, store.answers), state: changed ? 'waiting' : 'saved', error: '' });
    if (changed) timer = setTimeout(flush, 4000);
  } catch (e) {
    put({ state: 'error', error: (e as Error).message });
  } finally {
    busy = false;
  }
}
const later = () => { if (timer) clearTimeout(timer); timer = setTimeout(flush, 4000); };

export function setAnswer(group: 'general' | 'words', id: string, a: Partial<Answer>) {
  const { by: _by, ...old } = store.answers[group][id] ?? { choice: null, date: '' };
  const answers = { ...store.answers, [group]: { ...store.answers[group], [id]: { ...old, ...a, date: new Date().toISOString() } } };
  put({ answers, state: 'waiting' });
  keepAnswers(answers); // on the device at once
  later();
}
export function confirmGeneral() {
  const answers = { ...store.answers, confirmed: new Date().toISOString() };
  put({ answers, state: 'waiting' });
  keepAnswers(answers);
  flush();
}

export function useAnswers(): Store {
  const [x, setX] = useState(store);
  useEffect(() => {
    subs.add(setX);
    setX(store);
    reloadReview();
    return () => { subs.delete(setX); };
  }, []);
  return x;
}
