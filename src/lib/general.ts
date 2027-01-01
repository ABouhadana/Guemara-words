// The general questions and the proposed words: what the reviewer sees before the cards (owner, 2026-12-29).
// The texts come from the private repository; the answers are kept on the device at once, then saved in the private repository.
import { getJSON, setJSON } from './storage';
import { reviewerName } from './settings';
import { answersFile, asideOldTestAnswers, readPrivate, updatePrivate } from './privateData';

/** A piece of text: plain, or [style, ...pieces]: b bold, s small, m marked, he Hebrew, g grey, red, blue, pill, pillw, card (a card's number). */
export type Piece = string | [string, ...Piece[]];
export type Block =
  | { k: 'p' | 'box' | 'todo'; t: Piece[] }
  | { k: 'ul' | 'ol'; i: Piece[][] }
  | { k: 'card'; n: number }
  | { k: 'table'; r: [Piece[], Piece[]][] }
  | { k: 'scroll'; b: Block[] }
  | { k: 'kept'; h: string; t: Piece[]; a: string }
  | { k: 'sen'; ref: string; he: Piece[]; en: Piece[] }
  | { k: 'words'; right?: boolean; big?: boolean; h: Piece[]; w: [Piece[], Piece[]][] }; // big: two spellings to compare
export type Option = { id: string; text: Piece[]; now?: boolean; effect?: string; tone?: 'w' | 'g'; change?: Block[]; number?: string };
export type Question = { id: string; title: string; text: Block[]; example: Block[]; ask: string; options: Option[] };
export type ShortCard = { he: string; en?: string; count?: number; first?: Block };
export type GeneralData = { parts: { title: string; questions: Question[] }[]; cards: Record<string, ShortCard> };
export type ProposedWord = {
  id: string; en: string; he: string; n: string; p: 0 | 1; lit: string; ref: string; h: [string, string, string]; e: [string, string, string]; b?: [number, number][];
};

/** One answer; an answer taken back stays with choice null, so that it also goes away on the other devices. */
export type Answer = { choice: string | null; text?: string; number?: string; comment?: string; date: string; by?: string };
export type Answers = { general: Record<string, Answer>; words: Record<string, Answer>; confirmed?: string };
const EMPTY: Answers = { general: {}, words: {} };
const FILE = 'answers.json';
const LOCAL = 'review-answers';

export const newer = <A extends { date: string }>(a: Record<string, A> = {}, b: Record<string, A> = {}): Record<string, A> => {
  const o = { ...a };
  for (const [k, v] of Object.entries(b)) if (!o[k] || v.date > o[k].date) o[k] = v;
  return o;
};
/** For each question the newest answer wins. */
export const mergeAnswers = (a: Answers, b: Answers): Answers => {
  const m: Answers = { general: newer(a.general, b.general), words: newer(a.words, b.words) };
  const c = [a.confirmed, b.confirmed].filter((x): x is string => !!x).sort().pop();
  return c ? { ...m, confirmed: c } : m;
};

export const loadGeneral = () => readPrivate<GeneralData>('general-questions.json');
export const loadProposed = () => readPrivate<ProposedWord[]>('proposed-words.json');

/** The answers of this device and of the private repository together. */
export async function loadAnswers(): Promise<Answers> {
  await asideOldTestAnswers([LOCAL]);
  const mine = (await getJSON<Answers>(LOCAL)) ?? EMPTY;
  const saved = await readPrivate<Answers>(await answersFile(FILE));
  const all = saved ? mergeAnswers(mine, saved) : mine;
  await setJSON(LOCAL, all);
  return all;
}
export const keepAnswers = (a: Answers) => setJSON(LOCAL, a);

/** Saves the answers in the private repository and gives back all of them. */
export async function saveAnswers(a: Answers): Promise<Answers> {
  const by = await reviewerName();
  const sign = (r: Record<string, Answer>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.by ? v : { ...v, by }]));
  const mine = { ...a, general: sign(a.general), words: sign(a.words) };
  const all = await updatePrivate<Answers>(await answersFile(FILE), (old) => mergeAnswers(old ?? EMPTY, mine), `Review: general answers by ${by}`);
  await setJSON(LOCAL, mergeAnswers(((await getJSON<Answers>(LOCAL)) ?? EMPTY), all));
  return all;
}

export const answered = (q: Question, a?: Answer) => {
  const o = a && q.options.find((x) => x.id === a.choice);
  return !!o && (!o.number || !!a!.number?.trim());
};
/** All the general questions are answered, and the reviewer pressed Confirm after the last change. */
export const isConfirmed = (d: GeneralData, a: Answers) =>
  !!a.confirmed && d.parts.every((p) => p.questions.every((q) => answered(q, a.general[q.id]) && a.general[q.id].date <= a.confirmed!));

const flat = (p: Piece): string => (typeof p === 'string' ? p : p[0] === 'card' ? `Card ${p[1]}` : (p.slice(1) as Piece[]).map(flat).join(''));
export const plain = (t: Piece[]): string => t.map(flat).join('');
