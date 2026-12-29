// Meanings kept by the editor, as learners get them (no other imports: used by lexicon.ts and corrections.ts).
import type { Proposal } from './lexicon';

/** An alternate meaning as learners get it: its own sentence, its note. */
export type AltMeaning = { text: string; ref: string; he: string; hlStart: number; hlEnd: number; enHtml: string; note?: string; noteFr?: string; fr?: string; own?: boolean; examples?: import('./studentCards').StudentSentence[] };
export const altOf = (p: Proposal): AltMeaning | null =>
  p.ref && p.he && p.hlStart != null && p.hlEnd != null
    ? { text: p.text, ref: p.ref, he: p.he, hlStart: p.hlStart, hlEnd: p.hlEnd, enHtml: p.enHtml ?? '', note: p.note, fr: p.fr, own: p.own }
    : null;

