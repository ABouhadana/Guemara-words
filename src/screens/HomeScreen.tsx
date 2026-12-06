import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { Button, C, Card, s, TagLegend } from '../components/ui';
import {
  getHistory, getProgress, getSession, isMastered, modeForToday, Profile, QuizResult, QuizSession, QuizType, updateProfile, WordProgress,
} from '../lib/progress';
import { addDays, todayISO } from '../lib/storage';
import { MASTER } from '../lib/words';

export type Go = 'pagePicker' | 'reader' | 'quiz' | 'quizCore' | 'progress' | 'settings' | 'profiles';

const DAF = '#1E4E8C';
const CORE = '#B7791F';
const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export default function HomeScreen({ profile, go, onProfile }: { profile: Profile; go: (r: Go) => void; onProfile: (p: Profile) => void }) {
  const [sessions, setSessions] = useState<Record<QuizType, QuizSession | null>>({ daf: null, core: null });
  const [words, setWords] = useState<WordProgress[]>([]);
  const [history, setHistory] = useState<QuizResult[]>([]);

  const refresh = useCallback(async () => {
    setSessions({ daf: await getSession(profile.id, 'daf'), core: await getSession(profile.id, 'core') });
    setWords(Object.values(await getProgress(profile.id)));
    setHistory(await getHistory(profile.id));
  }, [profile.id]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const setFr = async (v: boolean) => {
    const p = { ...profile, showFr: v };
    await updateProfile(p);
    onProfile(p);
  };

  const label = (t: QuizType) => {
    const ss = sessions[t];
    return ss?.finished ? 'Done today ✓ — new quiz' : ss?.answers.length || ss?.lessonDone ? 'Resume' : 'Start';
  };

  const mode = modeForToday();
  const core = words.filter((w) => w.kind === 'master');
  const daf = words.filter((w) => w.kind === 'page');

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>Hello {profile.name}</Text>
      <Text style={[s.muted, { marginBottom: 12 }]}>Today: {mode === 'mcq' ? 'multiple choice (Sunday and Monday)' : 'typed answers in English'}</Text>

      <Week history={history} />

      <Card>
        <Text style={[s.label, { marginTop: 0 }]}>This daf</Text>
        <Text style={[s.h2, { marginTop: 0, marginBottom: 2 }]}>{profile.page.tractate} {profile.page.daf}</Text>
        <Text style={s.muted}>10 expressions from this page, with a lesson before the test.</Text>
        <Button title={label('daf')} onPress={() => go('quiz')} style={{ marginTop: 10, backgroundColor: DAF }} />
        <View style={[s.row, { gap: 8 }]}>
          <Button title="Change page" kind="secondary" onPress={() => go('pagePicker')} style={{ flex: 1 }} />
          <Button title="Read the full page" kind="secondary" onPress={() => go('reader')} style={{ flex: 1 }} />
        </View>
      </Card>

      <Card>
        <Text style={[s.label, { marginTop: 0 }]}>Core vocabulary</Text>
        <Text style={[s.h2, { marginTop: 0, marginBottom: 2 }]}>The {MASTER.length} key words of the Gemara</Text>
        <Text style={s.muted}>10 words a day with spaced review, shown in a sentence from your daf when possible.</Text>
        <Button title={label('core')} onPress={() => go('quizCore')} style={{ marginTop: 10, backgroundColor: CORE }} />
      </Card>

      <Card>
        <Text style={s.h2}>Overall progress</Text>
        <Bar label="Core vocabulary mastered" value={core.filter(isMastered).length} total={MASTER.length} color={CORE} />
        <Bar label="Daf expressions mastered" value={daf.filter(isMastered).length} total={daf.length} color={DAF} note={`${daf.length} seen`} />
        <Text style={[s.muted, { marginTop: 8 }]}>
          {history.length} quizzes · average {history.length ? Math.round((history.reduce((t, h) => t + h.score / h.total, 0) / history.length) * 100) : 0}%
        </Text>
        <Button title="Details" kind="ghost" onPress={() => go('progress')} />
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

      <Button title="Settings" kind="secondary" onPress={() => go('settings')} />
      <Button title="Switch profile" kind="ghost" onPress={() => go('profiles')} />
    </ScrollView>
  );
}

/** The last 6 study days (Shabbat skipped, today on the right): which quizzes were done each day. */
function Week({ history }: { history: QuizResult[] }) {
  const today = todayISO();
  const dates: string[] = [];
  for (let back = 0; dates.length < 6; back++) {
    const date = addDays(today, -back);
    const [y, m, dd] = date.split('-').map(Number);
    if (new Date(y, m - 1, dd).getDay() !== 6) dates.unshift(date);
  }
  const days = dates.map((date) => {
    const [y, m, dd] = date.split('-').map(Number);
    const d = DAYS[new Date(y, m - 1, dd).getDay()];
    const done = history.filter((h) => h.date === date);
    return {
      d, date,
      daf: done.some((h) => (h.type ?? 'daf') === 'daf'),
      core: done.some((h) => h.type === 'core'),
    };
  });
  const nDaf = days.filter((x) => x.daf).length;
  const nCore = days.filter((x) => x.core).length;
  return (
    <Card>
      <Text style={[s.h2, { marginVertical: 0 }]}>Last 6 days</Text>
      <View style={[s.row, { gap: 16, marginTop: 4 }]}>
        <View style={[s.row, { gap: 5 }]}><Dot on color={DAF} /><Text style={s.muted}>This daf <Text style={{ fontWeight: '700', color: C.ink }}>{nDaf}/6</Text></Text></View>
        <View style={[s.row, { gap: 5 }]}><Dot on color={CORE} /><Text style={s.muted}>Core vocabulary <Text style={{ fontWeight: '700', color: C.ink }}>{nCore}/6</Text></Text></View>
      </View>
      <View style={[s.row, { justifyContent: 'space-between', marginTop: 12 }]}>
        {days.map((x) => {
          const isToday = x.date === today;
          const future = x.date > today;
          const miss = !future && !isToday && !x.daf && !x.core;
          return (
            <View key={x.date} style={{ alignItems: 'center', width: 46, paddingVertical: 6, borderRadius: 10, backgroundColor: isToday ? C.accentSoft : miss ? '#FDECEC' : 'transparent', opacity: future ? 0.4 : 1 }}>
              <Text style={{ fontWeight: isToday ? '800' : '600', color: miss ? C.bad : C.ink }}>{x.d}</Text>
              <Text style={{ fontSize: 10, color: C.muted }}>{Number(x.date.slice(8))}</Text>
              <View style={[s.row, { gap: 3, marginTop: 4 }]}>
                <Dot on={x.daf} color={DAF} />
                <Dot on={x.core} color={CORE} />
              </View>
            </View>
          );
        })}
      </View>
    </Card>
  );
}

const Dot = ({ on, color }: { on: boolean; color: string }) => (
  <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: on ? color : 'transparent', borderWidth: 1.5, borderColor: on ? color : '#C9C4B8' }} />
);

function Bar({ label, value, total, color, note }: { label: string; value: number; total: number; color: string; note?: string }) {
  const pct = total ? value / total : 0;
  return (
    <View style={{ marginTop: 8 }}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={s.body}>{label}</Text>
        <Text style={[s.body, { fontWeight: '700' }]}>{value}/{total}</Text>
      </View>
      <View style={{ height: 8, backgroundColor: '#EEE9DD', borderRadius: 4, marginTop: 4, overflow: 'hidden' }}>
        <View style={{ width: `${Math.round(pct * 100)}%`, height: 8, backgroundColor: color }} />
      </View>
      {!!note && <Text style={[s.muted, { fontSize: 12, marginTop: 2 }]}>{note}</Text>}
    </View>
  );
}
