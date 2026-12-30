// The new cards as students see them (approved by the owner, 29 Dec 2026; form: handoffs/SCREEN-DATA.md in the private repository).
// A card is the review card after the reviewer's answers, so an edit shows at once on the Learn and the Test cards (item C1).
// For now only the owner's test copy has them. In the live app nothing changes until R. Jessurun has confirmed a card.
import type { Lang } from '../data/word-tags';
import type { MoreLine } from '../components/MoreSheet';
import { answersNow, loadCards, rowNow } from './cards';
import { loadCard, loadPlaces, viewCard, refOf, type Edit, type Meaning, type RSentence, type RCard, type CardView } from './reviewCard';
import { readPrivate } from './privateData';
import { PREVIEW, isRav } from './settings';

/** One sentence: the whole passage, our word in the Hebrew, and in the English between <mark> and </mark>. */
export type StudentSentence = { ref: string; he: string; hlStart: number; hlEnd: number; enHtml: string; line?: string };
export type StudentMeaning = { en: string; fr?: string; note?: string; sen: StudentSentence[] };
export type StudentLink = { n: string; rel: 'same' | 'close'; text: string; he?: string; en?: string };
/** Who stands behind the meaning. Only the Rav confirms. `set`: he changed it; `was`: the meaning before. */
export type RavMark = { date?: string; set?: boolean; was?: string };
export type StudentCard = {
  he: string; lang?: Lang; rashi?: boolean; also?: string; abbr?: string; daf?: string; frNotChecked?: boolean;
  meanings: StudentMeaning[]; // the main meaning first
  info: MoreLine[]; links?: StudentLink[]; rav?: RavMark;
};
type Text = [string, number, number, string];

export const MAIN_SENTENCES = 10, // R. Jessurun, general question 15, 30 Dec 2026
  OTHER_SENTENCES = 5;
export { isRav };

let texts: Record<string, Text> = {};
let samples: Record<string, StudentCard> = {};
const cards = new Map<string, RCard>();
let loading: Promise<void> | null = null;

/** Reads the new cards (the test copy only). */
export function loadStudentCards(): Promise<void> {
  if (!PREVIEW) return Promise.resolve();
  loading ??= (async () => {
    const [t, s] = await Promise.all([readPrivate<Record<string, Text>>('student-text.json'), readPrivate<Record<string, StudentCard>>('student-samples.json'), loadCards()]);
    texts = t ?? {};
    samples = s ?? {};
    for (const n of testCards()) { const c = await loadCard(n); if (c) cards.set(n, c); }
  })().catch(() => { loading = null; });
  return loading.then(moreSentences);
}
/** Sentences he added from "See all places": their text stands in the file of the places. */
const more = new Map<string, Record<string, RSentence>>();
const moreSentences = async () => {
  await Promise.all([...cards.values()].map(async (c) => {
    const e = answersNow()[c.n]?.edit;
    if (more.has(c.n) || !Object.keys(e?.places ?? {}).some((k) => !c.sent[k.slice(k.indexOf('/') + 1)])) return;
    const x = await loadPlaces(c.n).catch(() => null);
    if (x) more.set(c.n, x.t);
  }));
};
export const sampleCard = (n: string): StudentCard | undefined => samples[n];
const testCards = () => rowNow().filter((c) => c.processed && !c.example).map((c) => c.n);
export const newCards = () => testCards().filter((n) => cards.has(n));

const low = (x: string) => x.toLowerCase().replace(/[^a-z ]/g, '').trim();
const ravOf = (c: RCard, v: CardView, live?: { by?: string; date?: string; set?: boolean; was?: string }): RavMark | undefined => {
  const a = answersNow()[c.n];
  const row = rowNow().find((x) => x.n === c.n);
  const main = low(v.main.en);
  if (a?.done === 'confirmed' && a.version === row?.version) return { date: a.date, ...(v.mainChanged && c.today ? { set: true, was: c.today } : {}) };
  // the same meaning as the one he confirmed in December: still confirmed
  if (live && isRav(live.by) && c.today && main === low(c.today)) return { date: live.date, ...(live.set ? { set: true, was: live.was } : {}) };
  return undefined;
};

/** A new card for students, with everything the reviewer changed. undefined: this word has no new card. */
export function studentNow(n: string | number, live?: { by?: string; date?: string; set?: boolean; was?: string }): StudentCard | null | undefined {
  const c = cards.get(String(n));
  if (!c) return undefined;
  const a = answersNow()[c.n];
  const e: Edit = a?.edit && a.edit.version === rowNow().find((x) => x.n === c.n)?.version ? a.edit : {}; // changes made on an older version of the card no longer count
  const v = viewCard(c, e, more.get(c.n));
  if (v.away || a?.done === 'notkept') return null;
  const sen = (m: Meaning, max: number): StudentSentence[] => v.sentences(m).filter((p) => texts[`${c.n}/${p}`] || v.text(p)).slice(0, max + v.sentences(m).filter((p) => !m.sen.includes(p)).length).map((p) => {
    const t = texts[`${c.n}/${p}`], s = v.text(p), l = v.line(p);
    const line = l && !l.wait ? { line: l.text } : {};
    if (t) return { ref: refOf(p), he: t[0], hlStart: t[1], hlEnd: t[2], enHtml: t[3], ...line };
    const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const bold = (x: string, at: number) => { let o = '', q = 0; (s!.b ?? []).forEach(([a, b]) => { const i = Math.max(a - at, q), j = Math.min(b - at, x.length); if (i < j) { o += `${esc(x.slice(q, i))}<b>${esc(x.slice(i, j))}</b>`; q = j; } }); return o + esc(x.slice(q)); };
    const [a, w, z] = s!.en;
    return { ref: refOf(p), he: s!.he.join(''), hlStart: s!.he[0].length, hlEnd: s!.he[0].length + s!.he[1].length, enHtml: `${bold(a, 0)}${w ? `<mark>${esc(w)}</mark>` : ''}${bold(z, a.length + w.length)}`, ...line };
  });
  // a meaning that waits for an answer, or has no confirmed sentence, is not shown to students
  const others = v.others.filter((m) => !v.asked.has(m.id)).map((m) => ({ en: m.en, fr: m.fr, note: m.note, sen: sen(m, OTHER_SENTENCES) })).filter((m) => m.sen.length);
  const main = { en: v.main.en, fr: v.main.fr, note: v.main.note, sen: sen(v.main, MAIN_SENTENCES) };
  if (!main.sen.length) return null;
  const info = c.info.map((x, i) => ({ ...x, en: e.info?.[i] === undefined ? x.en : e.info[i] ?? '' })).filter((x) => !!x.en?.trim());
  const links = (c.links ?? []).filter((l) => e.links?.[l.n] !== 'no').map((l) => ({ n: l.n, rel: 'same' as const, text: 'Same meaning', he: l.he, en: l.en }));
  return {
    he: v.he ?? c.he, lang: v.lang, rashi: v.rashi, also: e.oldSpelling ? undefined : c.also?.join(' · '), meanings: [main, ...others], info, links, rav: ravOf(c, v, live),
  };
}

// ---------- hidden from students until the Rav answers (owner, 29 Dec 2026) ----------
const SINCE = '2026-12-30'; // an answer given after this day shows them again
/** No confirmed place for the main meaning. */
const HIDE_CARDS = [207, 329, 331, 336];
/** Other meanings of December that no second source confirms (list A2 of the approval queue). */
const HIDE_OTHERS: Record<number, string[]> = {
  22: ["that is to say that"],
  38: ["that which is written"],
  53: ["indeed"],
  58: ["even if"],
  62: ["nonetheless, at any rate"],
  63: ["how can these be compared"],
  76: ["he has"],
  78: ["they differ in this"],
  81: ["elsewhere, in another mishna"],
  86: ["certain"],
  94: ["himself, on his own"],
  96: ["from us ourselves"],
  122: ["he reconsidered, changed his mind"],
  148: ["a prohibited substance absorbed"],
  162: ["it is not necessary"],
  177: ["in the end, eventual outcome"],
  178: ["this opinion, this conclusion"],
  182: ["Desagrement"],
  194: ["directly"],
  220: ["the public, the masses"],
  236: ["as we wish to state"],
  248: ["greater number, abundance"],
  279: ["he placed his hand", "he posted guards"],
  280: ["second-degree"],
  288: ["is susceptible to impurity of food"],
  298: ["he asked to marry her"],
  302: ["even if"],
  337: ["it teaches us"],
  346: ["unspecified, not explicitly stated"],
};
export const hiddenCard = (n: number, date?: string) => HIDE_CARDS.includes(n) && !(date && date >= SINCE);
export const hiddenOther = (n: number, text: string, date?: string) => !!HIDE_OTHERS[n]?.includes(text) && !(date && date >= SINCE);
