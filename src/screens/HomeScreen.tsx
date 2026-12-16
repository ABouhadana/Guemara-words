import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { Button, C, Card, s, TagLegend, Tip } from '../components/ui';
import {
  getHistory, getProgress, getSession, isMastered, Profile, QuizResult, QuizSession, QuizType, updateProfile, WordProgress,
} from '../lib/progress';
import { addDays, todayISO } from '../lib/storage';
import { LEXICON, isDecided, loadDecisions } from '../lib/lexicon';
import { dafStatus } from '../lib/prepare';
import { editorToken } from '../lib/corrections';
import WordLookup from './WordLookup';
import { BrandFooter, BrandHeader, GOLD, GOLD_INK, NAVY, SERIF } from '../components/brand';
import { CORE_DEFAULT, nextTest, READY_SHARE, stageCounts, stageOf, Study, testsDue } from '../lib/study';

export type Go = 'pagePicker' | 'reader' | 'quiz' | 'quizCore' | 'progress' | 'settings' | 'profiles' | 'coreSettings' | 'dafSettings' | 'rules' | 'verify' | 'lexHome';

const DAF = NAVY;
const CORE = GOLD;
const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const pct = (x: number) => `${Math.round(x * 100)}%`;
type DafStatus = Awaited<ReturnType<typeof dafStatus>>;

export default function HomeScreen({ profile, go, onProfile }: { profile: Profile; go: (r: Go) => void; onProfile: (p: Profile) => void }) {
  const [sessions, setSessions] = useState<Record<QuizType, QuizSession | null>>({ daf: null, core: null });
  const [words, setWords] = useState<Record<string, WordProgress>>({});
  const [history, setHistory] = useState<QuizResult[]>([]);
  const [daf, setDaf] = useState<DafStatus | null>(null);
  const [editor, setEditor] = useState(false);
  const [ready, setReady] = useState<number | null>(null); // Core words reviewed (only those are taught)

  const refresh = useCallback(async () => {
    setSessions({ daf: await getSession(profile.id, 'daf'), core: await getSession(profile.id, 'core') });
    setWords(await getProgress(profile.id));
    setHistory(await getHistory(profile.id));
    setDaf(await dafStatus(profile));
  }, [profile]);

  useEffect(() => {
    refresh();
  }, [refresh]);
  useEffect(() => {
    editorToken().then((t) => setEditor(!!t));
    loadDecisions().then((d) => setReady(LEXICON.filter((w) => isDecided(w, d[w.n])).length)).catch(() => undefined);
  }, []);

  const setFr = async (v: boolean) => {
    const p = { ...profile, showFr: v };
    await updateProfile(p);
    onProfile(p);
  };

  const st: Study | null = daf?.study ?? null;
  const pageRef = `${profile.page.tractate} ${profile.page.daf}`;
  const started = (x: QuizSession | null) => !!x && !x.finished && !!x.modes && (x.answers.length > 0 || x.lessonDone || (x.lessonIdx ?? 0) > 0);
  const where = (x: QuizSession) =>
    !x.lessonDone && x.lesson?.length ? `lesson, word ${(x.lessonIdx ?? 0) + 1} of ${x.lesson.length}` : `question ${x.answers.length + 1} of ${x.entries.length}`;
  const label = (t: QuizType, due: { due: boolean; inDays: number }) => {
    const x = sessions[t];
    if (started(x)) return 'Resume';
    if (x?.finished) return 'Done today ✓ — practise again';
    return due.due ? 'Start today’s test' : `Practise now (next test in ${due.inDays} day${due.inDays > 1 ? 's' : ''})`;
  };

  const coreWords = Object.values(words).filter((w) => w.kind === 'master' && w.id.startsWith('lx:'));
  const active = st?.cycle?.active ?? [];
  const cycleDay = st?.cycle ? Math.round((Date.parse(todayISO()) - Date.parse(st.cycle.start)) / 86_400_000) + 1 : 0;
  const lastCycle = st?.cycleLog[st.cycleLog.length - 1];
  const r = daf?.results;

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <BrandHeader />
      <Text style={[s.h1, { fontFamily: SERIF, color: NAVY, fontSize: 22 }]}>Hello {profile.name}</Text>

      {(['daf', 'core'] as QuizType[]).map((t) => {
        const x = sessions[t];
        if (!x || !started(x)) return null;
        return (
          <Button
            key={t}
            title={`Continue where you left off · ${t === 'daf' ? 'This daf' : 'Core vocabulary'} · ${where(x)}`}
            onPress={() => go(t === 'daf' ? 'quiz' : 'quizCore')}
            style={{ backgroundColor: '#16A34A', marginBottom: 8 }}
          />
        );
      })}

      <Week history={history} st={st} />

      <WordLookup />

      {/* ---------- This daf ---------- */}
      <Card style={{ borderTopWidth: 4, borderTopColor: NAVY }}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={[s.label, { marginTop: 0, color: NAVY, fontWeight: '700' }]}>This daf</Text>
          <Pressable onPress={() => go('dafSettings')} hitSlop={10}><Text style={[s.link, { color: GOLD_INK }]}>⚙ Settings</Text></Pressable>
        </View>
        <Text style={[s.h2, { marginTop: 0, marginBottom: 2, fontFamily: SERIF, color: NAVY, fontSize: 22 }]}>{pageRef}</Text>
        {st && (
          <Text style={s.muted}>
            {st.daf.perTest} terms per test, every {st.daf.every === 1 ? 'day' : `${st.daf.every} days`}, plus {st.daf.checkups} check-up{st.daf.checkups === 1 ? '' : 's'}.
          </Text>
        )}
        {r && daf && (
          <View>
            <StageBar counts={stageCounts(daf.ids, words)} />
            <View style={{ marginTop: 6 }}>
              <Tip label="Mastery" value={r.tested ? `${pct(r.masteryPct)} · ${r.mastered}/${r.tested}` : '—'} info="Terms mastered out of the terms you have been tested on so far, on this daf." />
              <Tip label="Coverage" value={r.total ? `${r.tested}/${r.total} · ${pct(r.coveragePct)}` : `${r.tested}`} info="Terms you have been tested on, out of all the key terms chosen for this daf." />
              <Tip label="Essential terms mastered" value={`${r.essentialMastered}/${r.essentialTotal}`} info="The terms you cannot follow the sugya without (level 1). They need more correct answers to be mastered." />
              <Tip label="Recent accuracy" value={r.accuracy != null ? pct(r.accuracy) : '—'} info="Your average score over your last 3 tests on this daf: correct = 1 point, close = 0.75, wrong = 0. For example 4 points out of 6 questions = 67%." />
              <Tip label="Days on this daf" value={`${r.days}`} info="Days since your first test on this daf." />
            </View>
            {r.ready && (
              <Text style={[s.body, { color: C.good, fontWeight: '700', marginTop: 6 }]}>
                ✓ {pct(READY_SHARE)} of the Essential terms are mastered: you could move on to the next daf.
              </Text>
            )}
          </View>
        )}
        <Button title={label('daf', nextTest(history, 'daf', st?.daf.every ?? 1, pageRef))} onPress={() => go('quiz')} style={{ marginTop: 10, backgroundColor: DAF }} />
        <View style={[s.row, { gap: 8 }]}>
          <Button title="Change daf" kind="secondary" onPress={() => go('pagePicker')} style={{ flex: 1 }} />
          <Button title="Read the full page" kind="secondary" onPress={() => go('reader')} style={{ flex: 1 }} />
        </View>
      </Card>

      {/* ---------- Core vocabulary ---------- */}
      <Card style={{ borderTopWidth: 4, borderTopColor: GOLD }}>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={[s.label, { marginTop: 0, color: GOLD_INK, fontWeight: '700' }]}>★ Core vocabulary</Text>
          <Pressable onPress={() => go('coreSettings')} hitSlop={10}><Text style={[s.link, { color: GOLD_INK }]}>⚙ Settings</Text></Pressable>
        </View>
        <Text style={[s.h2, { marginTop: 0, marginBottom: 2, fontFamily: SERIF, color: NAVY }]}>The {LEXICON.length} key words of the Gemara</Text>
        <Text style={[s.muted, { fontSize: 13 }]}>{ready == null ? '' : `${ready} reviewed and ready to learn · the others come as they are verified`}</Text>
        {st?.cycle?.started ? (
          <Text style={s.muted}>Cycle {st.cycle.n} · day {Math.min(cycleDay, st.core.cycleDays)} of {st.core.cycleDays} · {active.length} active words</Text>
        ) : st?.cycle ? (
          <Text style={s.muted}>Cycle {st.cycle.n} · {active.length} words ready · day 1 starts with your next test</Text>
        ) : (
          <Text style={s.muted}>
            {(st?.core ?? CORE_DEFAULT).active} words at a time, in cycles of {(st?.core ?? CORE_DEFAULT).cycleDays} days. Your first cycle starts with your first test.
          </Text>
        )}
        {active.length > 0 && (
          <>
            <Text style={[s.label, { marginBottom: 0 }]}>This cycle</Text>
            <StageBar counts={stageCounts(active, words)} />
          </>
        )}
        <Text style={[s.label, { marginBottom: 0 }]}>All {LEXICON.length} words</Text>
        <ThinBar value={coreWords.filter(isMastered).length} total={LEXICON.length} color={CORE} />
        <View style={{ marginTop: 6 }}>
          {(() => {
            const tried = coreWords.reduce((t, w) => t + (w.checkTry ?? 0), 0);
            const ok = coreWords.reduce((t, w) => t + (w.checkOk ?? 0), 0);
            return (
              <Tip
                label="Check-ups held"
                value={tried ? `${pct(ok / tried)} · ${ok}/${tried}` : '—'}
                info="When a mastered word comes back as a check-up: how often you still knew it. It shows whether words stay learned."
              />
            );
          })()}
          {(() => {
            const recent = history.filter((h) => h.type === 'core').slice(-3);
            return <Tip label="Recent accuracy" value={recent.length ? pct(recent.reduce((t, h) => t + h.score / h.total, 0) / recent.length) : '—'} info="Your average score over your last 3 core tests: correct = 1 point, close = 0.75, wrong = 0." />;
          })()}
          {st && st.cycleLog.length > 0 && (() => {
            const per = st.cycleLog.reduce((t, c) => t + c.mastered.length, 0) / st.cycleLog.length;
            const left = LEXICON.length - coreWords.filter(isMastered).length;
            const cycles = per > 0 ? Math.ceil(left / per) : null;
            const months = cycles ? (cycles * st.core.cycleDays) / 30 : null;
            return (
              <Tip
                label="Pace"
                value={`${per.toFixed(1)} per cycle${months ? ` · ~${months < 2 ? Math.round(months * 4.3) + ' wk' : Math.round(months) + ' mo'} to go` : ''}`}
                info={`Words mastered per cycle, on average over ${st.cycleLog.length} cycle${st.cycleLog.length > 1 ? 's' : ''}.${cycles ? ` At this pace, the ${left} words left take about ${cycles} cycles (~${months! < 2 ? Math.round(months! * 4.3) + ' weeks' : Math.round(months!) + ' months'}).` : ''} You can change the active words or the cycle length in ⚙ Settings.`}
              />
            );
          })()}
        </View>
        {lastCycle && (
          <Text style={[s.muted, { marginTop: 6 }]}>
            Last cycle: {lastCycle.mastered.length} of {lastCycle.words.length} mastered, {lastCycle.words.length - lastCycle.mastered.length} carried over.
          </Text>
        )}
        <Button title={label('core', nextTest(history, 'core', st?.core.every ?? 1))} onPress={() => go('quizCore')} style={{ marginTop: 10, backgroundColor: CORE }} textColor={NAVY} />
      </Card>

      <Card>
        <Pressable onPress={() => setFr(!profile.showFr)} style={[s.row, { justifyContent: 'space-between' }]}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={[s.body, { fontWeight: '700' }]}>French translation</Text>
            <Text style={s.muted}>Machine translation, for extra context. Each card also has its own FR button.</Text>
          </View>
          <Switch value={!!profile.showFr} onValueChange={setFr} trackColor={{ true: '#16A34A', false: '#D4D4D4' }} />
        </Pressable>
      </Card>

      <Card>
        <TagLegend />
      </Card>

      <Button title="How it works (all the rules)" kind="secondary" onPress={() => go('rules')} />
      <Button title="Progress details and dafim studied" kind="secondary" onPress={() => go('progress')} />
      {editor && <Button title="✓ Verify · Core & daf terms (editor)" onPress={() => go('lexHome')} />}
      <Button title="Settings (API keys, editor mode)" kind="secondary" onPress={() => go('settings')} />
      <Button title="Switch profile" kind="ghost" onPress={() => go('profiles')} />
      <BrandFooter />
    </ScrollView>
  );
}

/**
 * The last 6 study days (Shabbat skipped, today on the right). Each test due that day is a circle
 * (gold = core, blue = daf), outlined until done, then filled. The day is green when all its tests are done,
 * yellow when some are, red when none are (today stays neutral until something is done).
 */
function Week({ history, st }: { history: QuizResult[]; st: Study | null }) {
  const today = todayISO();
  const dates: string[] = [];
  for (let back = 0; dates.length < 6; back++) {
    const date = addDays(today, -back);
    const [y, m, dd] = date.split('-').map(Number);
    if (new Date(y, m - 1, dd).getDay() !== 6) dates.unshift(date);
  }
  const days = dates.map((date) => {
    const [y, m, dd] = date.split('-').map(Number);
    const done = history.filter((h) => h.date === date);
    const doneCore = done.some((h) => h.type === 'core');
    const doneDaf = done.some((h) => (h.type ?? 'daf') === 'daf');
    const due = st ? testsDue(date, history, st) : { core: false, daf: false };
    const showCore = due.core || doneCore;
    const showDaf = due.daf || doneDaf;
    const required = Number(due.core) + Number(due.daf);
    const completed = Number(due.core && doneCore) + Number(due.daf && doneDaf);
    const state = required === 0 ? (doneCore || doneDaf ? 'all' : 'none') : completed === required ? 'all' : completed > 0 ? 'some' : 'missed';
    return { d: DAYS[new Date(y, m - 1, dd).getDay()], date, showCore, showDaf, doneCore, doneDaf, state, required };
  });
  const bg = (x: (typeof days)[number]) => {
    if (x.state === 'all') return '#DCF5E3';
    if (x.state === 'some') return '#FFF3C4';
    if (x.state === 'missed' && x.date !== today) return '#FDE2E2';
    return x.date === today ? C.accentSoft : 'transparent';
  };
  const full = days.filter((x) => x.required && x.state === 'all').length;
  const owed = days.filter((x) => x.required && x.date !== today).length + (days[days.length - 1].required ? 1 : 0);
  return (
    <Card>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={[s.h2, { marginVertical: 0, fontFamily: SERIF, color: NAVY, fontSize: 17 }]}>Last 6 days</Text>
        {owed > 0 && <Text style={s.muted}>{full}/{owed} days complete</Text>}
      </View>
      <View style={[s.row, { justifyContent: 'space-between', marginTop: 10 }]}>
        {days.map((x) => (
          <View key={x.date} style={{ alignItems: 'center', width: 46, paddingVertical: 6, borderRadius: 10, backgroundColor: bg(x), borderWidth: x.date === today ? 1.5 : 0, borderColor: C.accent }}>
            <Text style={{ fontWeight: x.date === today ? '800' : '600', color: C.ink }}>{x.d}</Text>
            <Text style={{ fontSize: 10, color: C.muted }}>{Number(x.date.slice(8))}</Text>
            <View style={[s.row, { gap: 3, marginTop: 4, minHeight: 11 }]}>
              {x.showDaf && <Dot on={x.doneDaf} color={DAF} />}
              {x.showCore && <Dot on={x.doneCore} color={CORE} />}
            </View>
          </View>
        ))}
      </View>
      <View style={[s.row, { gap: 12, marginTop: 10, justifyContent: 'center' }]}>
        <Text style={st_.legend}>Tests:</Text>
        <View style={[s.row, { gap: 4 }]}><Dot on color={DAF} /><Text style={st_.legend}>This daf</Text></View>
        <View style={[s.row, { gap: 4 }]}><Dot on color={CORE} /><Text style={st_.legend}>Core</Text></View>
        <View style={[s.row, { gap: 4 }]}><Dot on={false} color={C.muted} /><Text style={st_.legend}>due, not done</Text></View>
      </View>
      <View style={[s.row, { gap: 12, marginTop: 6, justifyContent: 'center' }]}>
        <Text style={st_.legend}>Days:</Text>
        <View style={[s.row, { gap: 4 }]}><Swatch c="#DCF5E3" /><Text style={st_.legend}>all done</Text></View>
        <View style={[s.row, { gap: 4 }]}><Swatch c="#FFF3C4" /><Text style={st_.legend}>some done</Text></View>
        <View style={[s.row, { gap: 4 }]}><Swatch c="#FDE2E2" /><Text style={st_.legend}>missed</Text></View>
      </View>
    </Card>
  );
}

const Swatch = ({ c }: { c: string }) => <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: c }} />;
const st_ = { legend: { fontSize: 12, color: C.muted } };

// Each word is in exactly one stage: the four numbers add up to the total.
const SEG = [
  { k: 'mastered', label: 'mastered', color: '#2F855A' },
  { k: 'typed', label: 'at the typed stage', color: NAVY },
  { k: 'mcq', label: 'at the multiple-choice stage', color: '#E0A33A' },
  { k: 'unseen', label: 'not started', color: '#DAD4C6' },
] as const;

/** Where all the words of a section stand: mastered, typed, multiple choice, not seen yet. */
function StageBar({ counts }: { counts: Record<'mastered' | 'typed' | 'mcq' | 'unseen', number> }) {
  const total = SEG.reduce((t, x) => t + counts[x.k], 0) || 1;
  return (
    <View style={{ marginTop: 10 }}>
      <View style={{ flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', backgroundColor: '#EEE9DD' }}>
        {SEG.map((x) => (counts[x.k] ? <View key={x.k} style={{ width: `${(counts[x.k] / total) * 100}%`, backgroundColor: x.color }} /> : null))}
      </View>
      <View style={[s.row, { flexWrap: 'wrap', gap: 10, marginTop: 6 }]}>
        {SEG.map((x) => (
          <View key={x.k} style={[s.row, { gap: 4 }]}>
            <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: x.color }} />
            <Text style={{ fontSize: 12, color: C.muted }}>{counts[x.k]} {x.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const Dot = ({ on, color }: { on: boolean; color: string }) => (
  <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: on ? color : 'transparent', borderWidth: 1.5, borderColor: on ? color : '#C9C4B8' }} />
);


function ThinBar({ value, total, color }: { value: number; total: number; color: string }) {
  return (
    <View style={[s.row, { gap: 8, marginTop: 6 }]}>
      <View style={{ flex: 1, height: 6, backgroundColor: '#EEE9DD', borderRadius: 3, overflow: 'hidden' }}>
        <View style={{ width: `${Math.round((value / (total || 1)) * 100)}%`, height: 6, backgroundColor: color }} />
      </View>
      <Text style={[s.body, { fontWeight: '700' }]}>{value}/{total} mastered</Text>
    </View>
  );
}
