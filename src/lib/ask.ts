// What one question asks about a word (Idea D): its main meaning in its sentence, another kept meaning in that
// meaning's own sentence, or — for the mastery check — every meaning, one sentence each.
import { variants } from './shared';
import { normFr } from './grading';
import type { Ask } from './study';
import type { WordEntry } from './words';

export const altTexts = (e: WordEntry) => (e.alts ?? []).map((a) => a.text);
export const allMeanings = (e: WordEntry) => [e.meaningEn, ...altTexts(e)];

/** The card as asked for one meaning: that meaning, its sentence, its note (the other meanings set aside). */
export function partEntry(e: WordEntry, part: number): WordEntry {
  if (part === 0 || !e.alts?.[part - 1]) return e;
  const a = e.alts[part - 1];
  return {
    ...e,
    ref: a.ref, sentenceHe: a.he, hlStart: a.hlStart, hlEnd: a.hlEnd, sentenceEnHtml: a.enHtml, sentenceEn: a.enHtml.replace(/<[^>]+>/g, ''),
    sentenceFr: '', sentenceFrHtml: undefined, phraseStart: undefined, phraseEnd: undefined, phraseEnHtml: undefined, phraseFrHtml: undefined,
    meaningEn: a.text, meaningFr: a.fr ?? '', acceptedEn: variants(a.text), acceptedFr: a.fr ? variants(a.fr) : [],
    mainNote: a.note, alts: undefined, examples: a.examples, line: a.examples?.[0]?.line, warn: undefined, alsoEn: undefined, altEn: undefined,
  };
}

/** The parts a question covers: one meaning, or all of them (mastery check). */
export const partsOf = (e: WordEntry, ask?: Ask): number[] => (!ask ? [0] : 'check' in ask ? allMeanings(e).map((_, i) => i) : [ask.part]);

/** The other meaning of this word that an answer gives, if any (counts as close, with an explanation). */
export function otherMeaningGiven(e: WordEntry, part: number, answer: string): string | null {
  const a = normFr(answer);
  if (!a) return null;
  const others = allMeanings(e).filter((_, i) => i !== part);
  return others.find((m) => variants(m).some((v) => normFr(v) === a)) ?? null;
}

export const meaningLabel = (e: WordEntry, part: number) => (e.alts?.length ? `Meaning ${part + 1} of ${e.alts.length + 1}` : '');
