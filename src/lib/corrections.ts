// The user's own corrections of a card's meaning (e.g. checked in ArtScroll), kept per profile.
import { getJSON, setJSON } from './storage';
import type { WordEntry } from './words';

export type Corrections = Record<string, string>; // card id → meaning

export async function getCorrections(pid: string): Promise<Corrections> {
  return (await getJSON<Corrections>(`corrections:${pid}`)) ?? {};
}

export async function setCorrection(pid: string, id: string, meaning: string | null): Promise<Corrections> {
  const all = await getCorrections(pid);
  if (meaning && meaning.trim()) all[id] = meaning.trim();
  else delete all[id];
  await setJSON(`corrections:${pid}`, all);
  return all;
}

/** The card as the user corrected it: their meaning is the answer, the app's meaning is still accepted. */
export function applyCorrection(e: WordEntry, c?: string): WordEntry {
  if (!c || c === e.meaningEn) return e;
  return {
    ...e,
    meaningEn: c,
    acceptedEn: [...e.acceptedEn, e.meaningEn],
    meaningFr: '',
    warn: e.warn?.filter((w) => w === 'phrase'),
    altEn: undefined,
    corrected: true,
  };
}
