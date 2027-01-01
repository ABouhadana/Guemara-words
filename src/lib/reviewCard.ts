// The data of one card for the reviewer, and the card as it stands after his answers (approved by the owner, 28-29 Dec 2026).
// The data is private (it names Soncino and CAL): it is read from the private repository with the reviewer's key.
// Form of the files: handoffs/SCREEN-DATA.md in the private repository.
import type { Lang } from '../data/word-tags';
import { TRACTATES } from '../data/tractates';
import type { Block, Piece } from './general';
import { readPrivate } from './privateData';

export type Tone = 'agree' | 'partial' | 'differ' | 'none';
/** [source, does it agree, its words for our word, its whole sentence] */
export type SourceWords = [string, Tone, string, string, [number, number][]?]; // the last one: the literal translation inside the text
export type Bold = [number, number][]; // the literal translation: from which letter to which letter of the whole English
export type RSentence = { b?: Bold; he: [string, string, string]; en: [string, string, string]; src?: SourceWords[]; line?: string };
export type Meaning = {
  id: string; en: string; fr?: string; count: number; found?: number; role: 'main' | 'kept' | 'off'; why?: string;
  sen: string[]; // the sentences students see, the first one first
  words?: { en: string; by: string | string[] }[]; // other words proposed for the main meaning
  dict?: [string, string][]; // dictionaries: name, what it says
  unsure?: boolean; // no confirmed sentence: `sen` is only what was found, students do not see it
  note?: string; own?: boolean;
  expression?: boolean; // an expression with another word, not a meaning of the word alone (card 63)
  look?: string[]; // a meaning students do not see: a few of the places found, for the reviewer only (owner, 2026-12-31); `sen` does not change
};
/** What an answer does to the card. */
export type Do = {
  main?: string; keep?: string[]; off?: string[]; gone?: string[]; en?: Record<string, string>; fr?: Record<string, string>;
  line?: 'yes' | 'no'; lang?: Lang; rashi?: boolean; away?: boolean;
  form?: string; // another form of the word: the card is prepared again
  he?: string; // the word itself, when nothing has to be prepared again
};
export type BoxOption = { id: string; text: string; sub?: string; do?: Do; after?: Block[]; // after: shown under the box once chosen
  own?: { what: 'en' | 'fr' | 'line' | 'spelling'; id: string; label: string; button: string } };
export type Box = {
  id: string; at: string; // 'word', 'sentence', 'others', or the id of a meaning
  title: string; over?: string; hint?: string; body: Block[]; more?: { open: string; close: string; body: Block[] }; ask?: string; options: BoxOption[];
  fr?: boolean; // about the French
  rows?: string[]; // meanings shown as lines inside the box while it waits
  one?: { title: string; yes: string; no: string }; // the words when only one of these meanings is still kept
  hides?: string[]; // meanings that wait for the answer: not in the lists before
  sentences?: string[]; of?: string; // sentences to accept one by one, for the meaning `of`
  line?: { text: string; places: string[] }; // a note under these sentences
  general?: { id: string; none: Block[]; answers: Record<string, { body: Block[]; proposal: string }> }; // follows his answer to a general question
  suggest?: string; // the id of the choice we suggest by a rule (owner, 2026-12-31): chosen in advance, he can change it; its reason is the `sub` of that choice
};
/** His answer to a box, or the choice we suggest while he has not answered. */
export const answerOf = (b: Box, e: Edit): { a: string; own?: string } | undefined => e.box?.[b.id] ?? (b.suggest ? { a: b.suggest } : undefined);
export type InfoLine = { k: string; he: string; en?: string };
export type Link = { n: string; he: string; en: string; lang?: Lang };
export type RCard = {
  n: string; he: string; lang?: Lang; rashi?: boolean; also?: string[]; example?: boolean;
  today?: string; // the main meaning on the card of today (his words)
  meanings: Meaning[]; sent: Record<string, RSentence>; boxes: Box[]; info: InfoLine[]; links?: Link[];
  spelling?: { before: Piece[] | string; beforeN: number | string; now: Piece[] | string; nowN: number | string; why: string; rule?: string }; result?: Block[];
  places: Record<string, number>;
};
export type PlacesFile = { m: Record<string, string[]>; t: Record<string, RSentence> };

export type PlaceState = 'show' | 'hide' | 'rem' | `move:${string}`;
/** Everything he did on the card; saved with his answer, so that he can stop and come back. */
export type Edit = {
  version?: string;
  box?: Record<string, { a: string; own?: string }>; sen?: Record<string, 'yes' | 'no'>; // key of sen: the place
  picked?: boolean; // he tapped the main meaning we suggest
  main?: string; own?: string; ownOn?: boolean; word?: string; fits?: Record<string, 'yes' | 'no'>; whyWrong?: string;
  frs?: Record<string, string>; // the French he typed himself, for any meaning (owner, 2026-12-31)
  kept?: Record<string, boolean>; added?: { m: Meaning; s: RSentence }[]; notes?: Record<string, string>;
  first?: Record<string, string>; places?: Record<string, PlaceState>; info?: Record<string, string | null>;
  lang?: Lang; rashi?: boolean; oldSpelling?: boolean; links?: Record<string, 'yes' | 'edit' | 'no'>; doubtWhy?: string;
};

const cards = new Map<string, Promise<RCard | null>>();
const places = new Map<string, Promise<PlacesFile | null>>();
const once = <T,>(m: Map<string, Promise<T | null>>, k: string, file: string) => {
  if (!m.has(k)) m.set(k, readPrivate<T>(file).catch((e) => { m.delete(k); throw e; }));
  return m.get(k)!;
};
export const loadCard = (n: string) => once(cards, n, `cards/${n}.json`);
export const loadPlaces = (n: string) => once(places, n, `cards/${n}-places.json`);

export const refOf = (p: string) => p.split('|')[0];
export const splitRef = (p: string) => { const m = refOf(p).match(/^(.*) (\d+[ab]):(\d+)$/); return m ? { tractate: m[1], daf: m[2], seg: Number(m[3]) } : { tractate: refOf(p), daf: '', seg: 0 }; };
const ORDER = new Map(TRACTATES.map((t, i) => [t.sefaria, i]));
/** The order of the Talmud. */
export const byTalmud = (a: string, b: string) => {
  const A = splitRef(a), B = splitRef(b), d = (x: string) => parseInt(x, 10) * 2 + (x.endsWith('b') ? 1 : 0);
  return (ORDER.get(A.tractate) ?? 99) - (ORDER.get(B.tractate) ?? 99) || d(A.daf) - d(B.daf) || A.seg - B.seg || Number(a.split('|')[1] ?? 0) - Number(b.split('|')[1] ?? 0);
};
const low = (t: string) => t.toLowerCase().replace(/[“”"’']/g, '').trim();
const stem = (t: string) => low(t).split(/\s+/).map((w) => (w.length > 4 && !w.endsWith('ss') ? w.replace(/(ing|ed|es|s)$/, '') : w)).join(' ');
const pieces = (t: string) => t.split(/[?!;,/.]/).map(stem).filter(Boolean);
const min = (m: Meaning, main: boolean) => (main ? 5 : 2);

export type Shown = Meaning & { state: 'main' | 'kept' | 'off'; asked?: Box; open?: boolean };
export type CardView = {
  main: Shown; others: Shown[]; off: Shown[]; asked: Set<string>; lang?: Lang; rashi: boolean; away: boolean; form?: string; he?: string;
  sentences: (m: Meaning) => string[]; line: (p: string) => { text: string; wait: boolean } | null; blue: (p: string) => boolean; state: (p: string, m: Meaning) => PlaceState;
  count: (m: Meaning) => number; words: { groups: [string, string[]][]; mine: string[]; all: number } | null;
  left: string[]; // the questions that wait, in the order of the page
  answered: (b: Box) => boolean; live: (b: Box) => boolean; mainChanged: boolean; empty: boolean; text: (p: string) => RSentence | undefined;
};

/** The card after his answers and changes. */
export function viewCard(c: RCard, e: Edit, more?: Record<string, RSentence>): CardView {
  const sent: Record<string, RSentence> = { ...more, ...c.sent, ...Object.fromEntries((e.added ?? []).filter((x) => x.m.sen.length).map((x) => [x.m.sen[0], x.s])) };
  const all = [...c.meanings, ...(e.added ?? []).map((x) => x.m)];
  // the key of a place in e.places is meaning/place; a place has one meaning only
  const placed = Object.entries(e.places ?? {}).map(([k, s]) => ({ m: k.slice(0, k.indexOf('/')), p: k.slice(k.indexOf('/') + 1), s }));
  const byPlace = new Map(placed.map((x) => [x.p, x.s]));
  const place = (p: string): PlaceState | undefined => byPlace.get(p) ?? (e.sen?.[p] === 'yes' ? 'show' : e.sen?.[p] === 'no' ? 'hide' : undefined);
  const enough = (b: Box) => { const m = all.find((x) => x.id === b.of)!; return m.sen.filter((p) => (place(p) ?? (m.unsure ? 'hide' : 'show')) === 'show').length + b.sentences!.filter((p) => place(p) === 'show').length >= min(m, m.role === 'main'); };
  const answered = (b: Box) => {
    if (b.sentences) return b.sentences.every((p) => !!place(p)) || enough(b);
    if (b.rows?.length && b.rows.every((id) => e.kept?.[id] === false)) return true;
    const a = answerOf(b, e), o = b.options.find((x) => x.id === a?.a);
    return !!o && (!o.own || !!a!.own?.trim());
  };
  const D = c.boxes.filter((b) => !b.sentences && answered(b)).map((b) => ({ b, a: answerOf(b, e), o: b.options.find((x) => x.id === answerOf(b, e)?.a) })).filter((x) => x.o).sort((x, y) => Number(!!y.b.fr) - Number(!!x.b.fr)); // the French first: new English words replace it
  const en: Record<string, string> = {}, fr: Record<string, string> = {}, keep: Record<string, boolean> = {}, gone = new Set<string>();
  let mainId = c.meanings.find((m) => m.role === 'main')!.id, lang = c.lang, rashi = !!c.rashi, away = false, form: string | undefined, he: string | undefined;
  for (const { a, o } of D) {
    const d = o!.do ?? {};
    Object.assign(en, d.en); Object.assign(fr, d.fr);
    if (o!.own) (o!.own.what === 'en' ? en : o!.own.what === 'fr' ? fr : {} as Record<string, string>)[o!.own.id] = a!.own!.trim();
    if (o!.own?.what === 'en' && low(a!.own!) !== low(all.find((m) => m.id === o!.own!.id)?.en ?? '')) fr[o!.own.id] = ''; // the same words typed again keep their French
    d.keep?.forEach((x) => { keep[x] = true; }); d.off?.forEach((x) => { keep[x] = false; }); d.gone?.forEach((x) => { if (e.kept?.[x] !== false) gone.add(x); });
    if (d.main) mainId = d.main;
    if (d.lang) lang = d.lang;
    if (d.rashi != null) rashi = d.rashi;
    if (d.away) away = true;
    if (d.form) form = d.form;
    if (d.he) he = d.he;
    if (o!.own?.what === 'spelling' && o!.own.id === 'he' && a!.own?.trim()) he = a!.own.trim(); // "Correct the spelling" of the word itself
  }
  if (e.main && all.some((m) => m.id === e.main)) mainId = e.main;
  if (e.lang) lang = e.lang;
  if (e.rashi != null) rashi = e.rashi;
  const typed = e.ownOn ? (e.own ?? '').trim() : '';
  const asked = new Set<string>(), hidden = new Set<string>();
  c.boxes.forEach((b) => { if (!answered(b)) { if (!b.fr && !b.sentences && all.some((m) => m.id === b.at)) asked.add(b.at); [...(b.rows ?? []), ...(b.hides ?? [])].forEach((x) => hidden.add(x)); } });
  // "Which English is better?" not answered yet: every choice is shown, in the order of the box, so nothing says which one is ours or his (owner, 2026-12-29)
  const choices = (id: string) => {
    const b = c.boxes.find((x) => !answered(x) && x.options.filter((o) => o.do?.en?.[id]).length > 1);
    return b ? b.options.map((o) => o.do?.en?.[id]).filter(Boolean).join(' / ') : '';
  };
  const list: Shown[] = all.filter((m) => !gone.has(m.id) && !hidden.has(m.id)).map((m) => {
    const isMain = m.id === mainId, kept = e.kept?.[m.id] ?? keep[m.id] ?? (m.role !== 'off');
    const own = isMain ? typed || e.word : '';
    const open = own ? '' : choices(m.id);
    const same = !!own && low(own) === low(en[m.id] || m.en); // his words are the words of the card: the French stays
    return { ...m, en: own || open || en[m.id] || m.en, open: !!open, fr: e.frs?.[m.id]?.trim() ? e.frs[m.id].trim() : open || (own && !same) ? '' : fr[m.id] ?? m.fr, note: e.notes?.[m.id] ?? m.note, state: isMain ? 'main' : kept || asked.has(m.id) ? 'kept' : 'off' };
  });
  const main = list.find((m) => m.state === 'main')!;
  const base0 = c.meanings.find((m) => m.id === mainId) ?? main;

  // his own words: the sentences that already use them need no answer
  const own = typed || (D.find((x) => x.o!.own?.what === 'en' && x.o!.own.id === mainId)?.a?.own) || '';
  let words: CardView['words'] = null;
  if (own && low(own) !== low(base0.en)) {
    const his = pieces(own), g = new Map<string, string[]>();
    const list0 = base0.sen.filter((p) => (place(p) ?? 'show') === 'show');
    list0.forEach((p) => { const k = low(sent[p]?.en[1] ?? '') || '…'; g.set(k, [...(g.get(k) ?? []), p]); });
    const mine = [...g].filter(([k]) => his.includes(stem(k)));
    words = { groups: [...g].filter(([k]) => !his.includes(stem(k))).sort((a, b) => b[1].length - a[1].length), mine: mine.flatMap(([, v]) => v), all: list0.length };
  }
  const waits = !!words && words.groups.some(([k]) => !e.fits?.[k]);
  const lineBox = c.boxes.find((b) => b.line);
  const line = (p: string) => {
    const g = words?.groups.find(([, v]) => v.includes(p));
    if (g) return { text: sent[p].en[1], wait: false };
    if (lineBox?.line!.places.includes(p)) {
      const a = answerOf(lineBox, e);
      if (!answered(lineBox)) return { text: lineBox.line!.text, wait: true };
      const o = lineBox.options.find((x) => x.id === a?.a);
      return o?.own ? { text: a!.own!.trim(), wait: false } : o?.do?.line === 'yes' ? { text: lineBox.line!.text, wait: false } : null;
    }
    return sent[p]?.line ? { text: sent[p].line!, wait: false } : null;
  };
  const state = (p: string, m: Meaning): PlaceState => place(p) ?? (m.sen.includes(p) && !m.unsure ? 'show' : 'hide');
  const sentences = (m: Meaning) => {
    const extra = [...placed.filter((x) => x.s === 'show' && x.m === m.id).map((x) => x.p), ...c.boxes.filter((b) => b.of === m.id).flatMap((b) => b.sentences!.filter((p) => place(p) === 'show'))];
    const off = new Set(m.id === mainId ? words?.groups.filter(([k]) => e.fits?.[k] === 'no').flatMap(([, v]) => v) : []);
    let l = [...new Set([...m.sen, ...extra])].filter((p) => (place(p) ?? (m.unsure ? 'hide' : 'show')) === 'show' && !off.has(p));
    if (extra.some((p) => !m.sen.includes(p))) l = l.sort((x, y) => Number(y === m.sen[0]) - Number(x === m.sen[0]) || byTalmud(x, y)); // the first one stays the first one
    const f = e.first?.[m.id];
    return f && l.includes(f) ? [f, ...l.filter((p) => p !== f)] : l;
  };
  // only the questions that still make sense: nothing else is asked on a card taken away, or made again
  const stop = away || !!form;
  const AT = (b: Box) => (b.at === 'word' ? 0 : b.at === 'sentence' ? 1 : b.at === mainId || b.at === base0.id ? 2 : b.at === 'others' ? 99 : 10 + all.findIndex((m) => m.id === b.at));
  // the two French words belong to our English: with other English words the question makes no sense
  // (an English choice that says nothing about the French, our own wording, keeps the French question; one with fr: '' has no French yet: "will be added later"; owner, 2026-12-31)
  const other = (id: string) => D.some((x) => !x.b.fr && ((!!x.o!.do?.en?.[id] && x.o!.do?.fr?.[id] != null) || (x.o!.own?.what === 'en' && x.o!.own.id === id)));
  const live = (b: Box) => !(typed && b.options.some((o) => o.own?.what === 'en' && o.own.id === mainId)) && !(b.fr && (list.find((m) => m.id === b.at)?.state === 'off' || (b.at === mainId && (typed || e.word)) || other(b.at)));
  const first = c.boxes.some((b) => b.at === 'word' && !answered(b) && b.options.some((o) => o.do?.away));
  const left = (stop || first ? c.boxes.filter((b) => b.at === 'word') : c.boxes).filter((b) => live(b) && !answered(b)).sort((a, b) => AT(a) - AT(b)).map((b) => b.id);
  if (waits && !stop) left.push('own');
  const count = (m: Meaning) => {
    const out = placed.filter((x) => x.m === m.id && (x.s === 'rem' || x.s.startsWith('move:'))).length;
    return Math.max(0, (c.places[m.id] ?? m.count) - out + placed.filter((x) => x.s === `move:${m.id}`).length);
  };
  return {
    main, others: list.filter((m) => m.state === 'kept'), off: list.filter((m) => m.state === 'off'), asked, lang, rashi, away, form, he, sentences, line,
    blue: (p) => !!words?.groups.some(([, v]) => v.includes(p)), state, count, words, left, answered,
    live, mainChanged: ![c.today ?? '', c.meanings.find((m) => m.role === 'main')!.en].map(low).includes(low(main.en)), empty: !!e.ownOn && !typed, text: (p) => sent[p],
  };
}
export const isLive = (c: RCard, v: CardView, b: Box) => {
  if (v.away || v.form) return b.at === 'word';
  if (c.boxes.some((x) => x.at === 'word' && !v.answered(x) && x.options.some((o) => o.do?.away))) return b.at === 'word';
  return v.live(b);
};

/** The other meaning of this card that already has these words (as scripts/process/other_words.py): his own words must not make the same meaning twice. */
const stemOf = (w: string) => (w.length > 4 ? w.replace(/(er|est|ing|ed|es|s|d|e)$/, '') : w);
const keyOf = (t: string) => t.toLowerCase().replace(/’/g, "'").replace(/\([^)]*\)/g, ' ').replace(/[^a-z' ]/g, ' ').split(' ').filter((w) => w && !['a', 'an', 'the', 'he', 'it', 'they', 'she'].includes(w)).map(stemOf).join(' ');
export const alreadyOn = (text: string, meanings: Meaning[], id: string): Meaning | undefined => {
  const mine = text.replace(/\([^)]*\)/g, ' ').split(/[;,/?]| or /).map(keyOf).filter(Boolean);
  return meanings.find((m) => m.id !== id && m.en.replace(/\([^)]*\)/g, ' ').split(/[;,/?]| or /).some((x) => mine.includes(keyOf(x))));
};
