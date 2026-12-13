// Study rules: each word's journey (new → multiple choice → typed → mastered), the settings of the two
// sections (Core vocabulary, This daf), which words each test takes, and the results of each section.
import { addDays, getJSON, setJSON, todayISO } from './storage';
import type { WordEntry } from './words';
import type { PartProgress, QuizResult, WordProgress } from './progress';

// ---------- settings ----------
export type CoreSettings = {
  active: number; // words in the active set
  cycleDays: number; // length of a cycle
  every: number; // a test every X days
  checkups: number; // mastered words re-tested per test
  mcq: number; // correct multiple-choice answers (different days) before typed answers
  typed: number; // correct typed answers (different days) to master
};
export type DafSettings = {
  perTest: number; // terms to learn per test
  every: number;
  checkups: number; // mastered terms of this daf re-tested per test
  mcq: number;
  typed: number;
  typedEssential: number; // for Essential terms
};
export const CORE_DEFAULT: CoreSettings = { active: 5, cycleDays: 6, every: 1, checkups: 3, mcq: 3, typed: 3 };
export const DAF_DEFAULT: DafSettings = { perTest: 5, every: 1, checkups: 1, mcq: 3, typed: 3, typedEssential: 4 };
export const READY_SHARE = 0.85; // "ready to move on" hint: share of Essential terms mastered
export const CHECK_GAPS = [7, 14, 30]; // days between check-ups of a mastered word

export type CycleLog = { n: number; start: string; end: string; words: string[]; mastered: string[] };
export type DafSummary = {
  pageRef: string; start: string; end: string; tested: number; mastered: number; total: number;
  essentialMastered: number; essentialTotal: number;
};
export type Study = {
  core: CoreSettings;
  daf: DafSettings;
  cycle?: { n: number; start: string; active: string[]; started?: boolean }; // started: counts from the first completed test
  cycleLog: CycleLog[];
  dafStart: Record<string, string>; // pageRef → first day on that daf
  dafHistory: DafSummary[];
};

export async function getStudy(pid: string): Promise<Study> {
  const s = await getJSON<Partial<Study>>(`study:${pid}`);
  return {
    core: { ...CORE_DEFAULT, ...(s?.core ?? {}) },
    daf: { ...DAF_DEFAULT, ...(s?.daf ?? {}) },
    cycle: s?.cycle,
    cycleLog: s?.cycleLog ?? [],
    dafStart: s?.dafStart ?? {},
    dafHistory: s?.dafHistory ?? [],
  };
}
export const saveStudy = (pid: string, s: Study) => setJSON(`study:${pid}`, s);

// ---------- a word's journey ----------
export type Stage = 'new' | 'mcq' | 'typed' | 'mastered';
export type Mode = 'mcq' | 'typed';
export type Verdict = 'exact' | 'close' | 'wrong';

/** Stage of a word (older progress, from before the stages, is read in a compatible way). */
export function stageOf(p?: WordProgress): Stage {
  if (!p) return 'new';
  if (p.stage) return p.stage;
  if ((p.box ?? 0) >= 3) return 'mastered';
  return p.seen ? 'mcq' : 'new';
}

/** Thresholds that apply to a word. */
export function thresholds(e: { kind: string; level?: number }, st: Study) {
  if (e.kind === 'master') return { mcq: st.core.mcq, typed: st.core.typed };
  return { mcq: st.daf.mcq, typed: e.level === 1 ? st.daf.typedEssential : st.daf.typed };
}

/** How the word is asked: multiple choice until it has passed that stage, then typed (also for check-ups). */
export const modeFor = (p?: WordProgress): Mode => (['typed', 'mastered'].includes(stageOf(p)) ? 'typed' : 'mcq');

/**
 * Applies one answer. Counts go up at most once a day per word ("on different days").
 * - multiple choice: correct → +1 (then typed at the threshold); wrong → back to 0.
 * - typed: correct → +1 (then mastered at the threshold); close → no change; wrong → back to 0,
 *   and two wrong typed answers in a row send the word back to multiple choice.
 * - mastered (check-up): correct → next check-up later (7, 14, then 30 days); wrong → back to typed.
 */
export function applyAnswer(p: WordProgress, mode: Mode, v: Verdict, t: { mcq: number; typed: number }, today = todayISO()): WordProgress {
  const q: WordProgress = { ...p, stage: stageOf(p), mcqOk: p.mcqOk ?? 0, typedOk: p.typedOk ?? 0, typedMiss: p.typedMiss ?? 0 };
  const newDay = q.okDay !== today;
  if (q.stage === 'new') q.stage = 'mcq';
  if (q.stage === 'mastered') {
    q.checkTry = (q.checkTry ?? 0) + 1;
    if (v === 'exact') q.checkOk = (q.checkOk ?? 0) + 1;
    if (v === 'exact') {
      q.check = Math.min((q.check ?? 0) + 1, CHECK_GAPS.length - 1);
      q.nextCheck = addDays(today, CHECK_GAPS[q.check]);
    } else if (v === 'wrong') {
      q.stage = 'typed';
      q.typedOk = 0;
      q.typedMiss = 1;
    }
    return q;
  }
  if (mode === 'mcq' || q.stage === 'mcq') {
    if (v === 'exact') {
      if (newDay) {
        q.mcqOk! += 1;
        q.okDay = today;
      }
      if (q.mcqOk! >= t.mcq) {
        q.stage = 'typed';
        q.typedOk = 0;
        q.typedMiss = 0;
        q.okDay = undefined; // a typed answer may count the same day the word moves up
      }
    } else if (v === 'wrong') q.mcqOk = 0;
    return q;
  }
  // typed
  if (v === 'exact') {
    q.typedMiss = 0;
    if (newDay) {
      q.typedOk! += 1;
      q.okDay = today;
    }
    if (q.typedOk! >= t.typed) {
      q.stage = 'mastered';
      q.check = 0;
      q.nextCheck = addDays(today, CHECK_GAPS[0]);
    }
  } else if (v === 'wrong') {
    q.typedOk = 0;
    q.typedMiss! += 1;
    if (q.typedMiss! >= 2) {
      q.stage = 'mcq';
      q.mcqOk = 0;
      q.typedMiss = 0;
    }
  }
  return q;
}

// ---------- words with several meanings (Idea D, owner 2026-12-12/13) ----------
// Meaning 1 first (multiple choice, then typed); each kept other meaning joins once meaning 1 has a correct typed
// answer, and follows the same steps in its own sentence. The word takes one place in the active set and one
// question per test. When every meaning is done, the mastery check asks all of them at once (one sentence each);
// the word is mastered only when it is passed. Check-ups of such a word are a mastery check too.
export type Ask = { part: number } | { check: true }; // part 0 = meaning 1, part k = the k-th other meaning

const partOf = (p: WordProgress | undefined, text: string): PartProgress => p?.parts?.[text] ?? { stage: 'new', mcqOk: 0, typedOk: 0, typedMiss: 0 };

/** What a word is asked next. */
export function askFor(p: WordProgress | undefined, alts: string[]): Ask {
  if (!alts.length) return { part: 0 };
  if (stageOf(p) === 'mastered') return { check: true };
  if (!p?.altsOpen) return { part: 0 };
  const open: { part: number; last: string }[] = [];
  if (!p.mainDone) open.push({ part: 0, last: p.mainLast ?? '' });
  alts.forEach((t, i) => {
    const q = partOf(p, t);
    if (q.stage !== 'mastered') open.push({ part: i + 1, last: q.last ?? '' });
  });
  if (!open.length) return { check: true };
  // the meaning asked longest ago (a new one first)
  return { part: open.sort((a, b) => a.last.localeCompare(b.last) || a.part - b.part)[0].part };
}

/** How a question is asked: multiple choice until that meaning passed that stage; the mastery check is typed. */
export function modeForAsk(p: WordProgress | undefined, ask: Ask, alts: string[]): Mode {
  if ('check' in ask) return 'typed';
  if (ask.part === 0) return modeFor(p);
  return ['typed', 'mastered'].includes(partOf(p, alts[ask.part - 1]).stage) ? 'typed' : 'mcq';
}

/** One answer about one meaning of a word that has several. */
export function applyPart(p: WordProgress, part: number, alts: string[], mode: Mode, v: Verdict, t: { mcq: number; typed: number }, today = todayISO()): WordProgress {
  if (part === 0) {
    const q = applyAnswer(p, mode, v, t, today);
    if (mode === 'typed' && v === 'exact' && alts.length) q.altsOpen = true;
    if (alts.length && q.stage === 'mastered') {
      q.stage = 'typed'; // meaning 1 is done; the word waits for the other meanings and the mastery check
      q.mainDone = true;
      delete q.check;
      delete q.nextCheck;
    }
    q.mainLast = today;
    return q;
  }
  const text = alts[part - 1];
  const cur = partOf(p, text);
  const tmp = applyAnswer({ ...p, stage: cur.stage, mcqOk: cur.mcqOk, typedOk: cur.typedOk, typedMiss: cur.typedMiss, okDay: cur.okDay }, mode, v, t, today);
  const next: PartProgress = { stage: tmp.stage!, mcqOk: tmp.mcqOk ?? 0, typedOk: tmp.typedOk ?? 0, typedMiss: tmp.typedMiss ?? 0, okDay: tmp.okDay, last: today };
  return { ...p, parts: { ...(p.parts ?? {}), [text]: next } };
}

/** The mastery check (or a check-up of such a word): one verdict per meaning, meaning 1 first. */
export function applyCheck(p: WordProgress, alts: string[], verdicts: Verdict[], today = todayISO()): WordProgress {
  const q: WordProgress = { ...p, parts: { ...(p.parts ?? {}) } };
  const wasMastered = stageOf(p) === 'mastered';
  if (wasMastered) q.checkTry = (q.checkTry ?? 0) + 1;
  if (verdicts.every((v) => v === 'exact')) {
    if (wasMastered) q.checkOk = (q.checkOk ?? 0) + 1;
    q.check = wasMastered ? Math.min((q.check ?? 0) + 1, CHECK_GAPS.length - 1) : 0;
    q.nextCheck = addDays(today, CHECK_GAPS[q.check]);
    q.stage = 'mastered';
    return q;
  }
  // a missed meaning goes back to practice (typed); the check comes back when it is done again
  if (verdicts[0] === 'wrong') {
    q.mainDone = false;
    q.typedOk = 0;
    q.typedMiss = 1;
  }
  alts.forEach((txt, i) => {
    if (verdicts[i + 1] === 'wrong') q.parts![txt] = { ...partOf(p, txt), stage: 'typed', typedOk: 0, typedMiss: 1 };
  });
  if (wasMastered) {
    q.stage = 'typed';
    delete q.check;
    delete q.nextCheck;
  }
  return q;
}

/** Text of a word's place in its journey, e.g. "Multiple choice · 2 of 3". */
export function stageText(p: WordProgress | undefined, t: { mcq: number; typed: number }): string {
  const s = stageOf(p);
  if (s !== 'mastered' && p?.mainDone) return 'Meaning 1 done · the other meanings, then the mastery check';
  if (s === 'new') return 'New';
  if (s === 'mcq') return `Multiple choice · ${p?.mcqOk ?? 0} of ${t.mcq}`;
  if (s === 'typed') return `Typed · ${p?.typedOk ?? 0} of ${t.typed}`;
  return 'Mastered';
}

// ---------- when the next test is due ----------
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

export function nextTest(history: QuizResult[], type: 'core' | 'daf', every: number, pageRef?: string): { due: boolean; inDays: number } {
  const last = [...history].reverse().find((h) => (h.type ?? 'daf') === type && (type === 'core' || h.pageRef === pageRef));
  if (!last) return { due: true, inDays: 0 };
  const left = every - dayDiff(last.date, todayISO());
  return { due: left <= 0, inDays: Math.max(0, left) };
}

// ---------- check-ups: mastered words, due ones first, then the longest unseen ----------
/** Never a word seen today or yesterday, so a word just mastered is not asked again at once. */
function checkups(mastered: WordProgress[], n: number, today = todayISO()): string[] {
  const yesterday = addDays(today, -1);
  return mastered
    .filter((p) => p.last < yesterday)
    .sort((a, b) => {
      const da = (a.nextCheck ?? '') <= today ? 0 : 1;
      const db = (b.nextCheck ?? '') <= today ? 0 : 1;
      return da - db || (a.nextCheck ?? '').localeCompare(b.nextCheck ?? '') || a.last.localeCompare(b.last);
    })
    .slice(0, n)
    .map((p) => p.id);
}

// ---------- Core vocabulary ----------
/**
 * The active set: a word stays in it until it is mastered. When a cycle ends (or when every active word is
 * mastered), the mastered words leave and only the freed places get new words: first words already met
 * but not mastered, then new words (those on the current daf first, then in list order).
 */
export function ensureCycle(st: Study, progress: Record<string, WordProgress>, order: string[], today = todayISO()): CycleLog | null {
  const mastered = (id: string) => stageOf(progress[id]) === 'mastered';
  const c = st.cycle;
  if (c && !c.started) return null; // the cycle's days are counted from its first completed test
  const over = !c || dayDiff(c.start, today) >= st.core.cycleDays || c.active.every(mastered);
  if (!over) return null;
  let log: CycleLog | null = null;
  if (c) {
    log = { n: c.n, start: c.start, end: today, words: c.active, mastered: c.active.filter(mastered) };
    st.cycleLog = [...st.cycleLog, log].slice(-50);
  }
  const keep = (c?.active ?? []).filter((id) => !mastered(id));
  const met = order.filter((id) => progress[id] && !mastered(id) && !keep.includes(id));
  const fresh = order.filter((id) => !progress[id] && !keep.includes(id));
  st.cycle = { n: (c?.n ?? 0) + 1, start: today, active: [...keep, ...met, ...fresh].slice(0, st.core.active), started: false };
  return log;
}

/** Called when a core test is completed: the cycle's day 1 is the day of its first completed test. */
export function markCycleStarted(st: Study, today = todayISO()): boolean {
  if (!st.cycle || st.cycle.started) return false;
  st.cycle = { ...st.cycle, start: today, started: true };
  return true;
}

/** Where words stand, for the progress bars. */
export function stageCounts(ids: string[], progress: Record<string, WordProgress>) {
  const c = { mastered: 0, typed: 0, mcq: 0, unseen: 0 };
  for (const id of ids) {
    const s = stageOf(progress[id]);
    if (s === 'mastered') c.mastered++;
    else if (s === 'typed') c.typed++;
    else if (s === 'mcq') c.mcq++;
    else c.unseen++;
  }
  return c;
}

/**
 * Tests due on a given day: from the first test of each kind, one every X days (Shabbat aside).
 * Used by "Last 6 days".
 */
export function testsDue(day: string, history: QuizResult[], st: Study): { core: boolean; daf: boolean } {
  const first = (t: 'core' | 'daf') => history.filter((h) => (h.type ?? 'daf') === t).map((h) => h.date).sort()[0];
  const due = (t: 'core' | 'daf', every: number) => {
    const f = first(t);
    return !!f && day >= f && dayDiff(f, day) % every === 0;
  };
  return { core: due('core', st.core.every), daf: due('daf', st.daf.every) };
}

/** Core test: the active words not yet mastered, plus the set number of check-ups of mastered core words. */
export function coreTestIds(st: Study, progress: Record<string, WordProgress>): string[] {
  const active = (st.cycle?.active ?? []).filter((id) => stageOf(progress[id]) !== 'mastered');
  const mastered = Object.values(progress).filter((p) => p.kind === 'master' && p.id.startsWith('lx:') && stageOf(p) === 'mastered'); // Lexique only
  return [...active, ...checkups(mastered, st.core.checkups)];
}

// ---------- This daf ----------
/**
 * Daf test: about half new terms (in teaching order) and half terms in progress (Essential first, then the
 * weakest), filled from the other group when one runs short; plus the set number of mastered terms of this daf.
 */
export function dafTestIds(st: Study, progress: Record<string, WordProgress>, order: string[], entries: WordEntry[]): string[] {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const fresh = order.filter((id) => !progress[id]);
  // in progress: Essential terms get up to half the places, the rest go to the terms seen longest ago
  const prog = order.filter((id) => progress[id] && stageOf(progress[id]) !== 'mastered').sort((a, b) => progress[a].last.localeCompare(progress[b].last));
  const ess = prog.filter((id) => byId.get(id)?.level === 1);
  const inProgress = [...ess.slice(0, Math.ceil(st.daf.perTest / 4))];
  for (const id of prog) if (!inProgress.includes(id)) inProgress.push(id);
  const n = st.daf.perTest;
  let nNew = Math.min(fresh.length, Math.ceil(n / 2));
  let nProg = Math.min(inProgress.length, n - nNew);
  nNew = Math.min(fresh.length, n - nProg);
  nProg = Math.min(inProgress.length, n - nNew);
  const mastered = order.map((id) => progress[id]).filter((p): p is WordProgress => !!p && stageOf(p) === 'mastered');
  return [...fresh.slice(0, nNew), ...inProgress.slice(0, nProg), ...checkups(mastered, st.daf.checkups)];
}

/** Results of a daf. */
export function dafResults(pageRef: string, entries: WordEntry[], progress: Record<string, WordProgress>, history: QuizResult[], st: Study) {
  const here = entries.map((e) => ({ e, p: progress[e.id] }));
  const tested = here.filter((x) => x.p?.seen);
  const mastered = tested.filter((x) => stageOf(x.p) === 'mastered');
  const essential = here.filter((x) => x.e.level === 1);
  const essentialMastered = essential.filter((x) => stageOf(x.p) === 'mastered');
  const recent = history.filter((h) => (h.type ?? 'daf') === 'daf' && h.pageRef === pageRef).slice(-3);
  const accuracy = recent.length ? recent.reduce((t, h) => t + h.score / h.total, 0) / recent.length : null;
  const start = st.dafStart[pageRef];
  return {
    total: entries.length,
    tested: tested.length,
    mastered: mastered.length,
    masteryPct: tested.length ? mastered.length / tested.length : 0,
    coveragePct: entries.length ? tested.length / entries.length : 0,
    essentialTotal: essential.length,
    essentialMastered: essentialMastered.length,
    accuracy,
    days: start ? dayDiff(start, todayISO()) + 1 : 0,
    ready: essential.length > 0 && essentialMastered.length / essential.length >= READY_SHARE,
  };
}
