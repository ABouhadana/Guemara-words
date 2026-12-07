import React, { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { C, Card, s } from '../components/ui';
import { getHistory, getProgress, isDifficult, isMastered, Profile, QuizResult, WordProgress } from '../lib/progress';
import { DafSummary, getStudy, stageOf } from '../lib/study';

export default function ProgressScreen({ profile }: { profile: Profile }) {
  const [history, setHistory] = useState<QuizResult[]>([]);
  const [words, setWords] = useState<WordProgress[]>([]);
  const [dafim, setDafim] = useState<DafSummary[]>([]);

  useEffect(() => {
    getHistory(profile.id).then(setHistory);
    getProgress(profile.id).then((p) => setWords(Object.values(p)));
    getStudy(profile.id).then((st) => setDafim(st.dafHistory));
  }, [profile.id]);

  const mastered = words.filter(isMastered).sort((a, b) => b.last.localeCompare(a.last));
  const difficult = words.filter(isDifficult).sort((a, b) => b.wrong + b.close - (a.wrong + a.close));
  const recent = history.slice(-14);
  const avg = history.length ? history.reduce((t, h) => t + h.score / h.total, 0) / history.length : 0;

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>{profile.name}’s progress</Text>
      <Text style={s.muted}>
        {history.length} quizzes · average {Math.round(avg * 100)}% · {words.length} words seen
      </Text>

      <Card style={{ marginTop: 12 }}>
        <Text style={s.h2}>Recent quiz scores</Text>
        {recent.length === 0 && <Text style={s.muted}>No quizzes yet.</Text>}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 130, gap: 4 }}>
          {recent.map((h, i) => {
            const pct = h.score / h.total;
            return (
              <View key={i} style={{ flex: 1, alignItems: 'center' }}>
                <Text style={{ fontSize: 10, color: C.muted }}>{Math.round(pct * 10 * 10) / 10}</Text>
                <View style={{ width: '80%', height: Math.max(4, pct * 100), backgroundColor: pct >= 0.8 ? C.good : pct >= 0.5 ? C.mid : C.bad, borderRadius: 4 }} />
                <Text style={{ fontSize: 9, color: C.muted }}>{h.date.slice(5)}</Text>
              </View>
            );
          })}
        </View>
      </Card>

      <Card>
        <Text style={s.h2}>Dafim studied ({dafim.length})</Text>
        {dafim.length === 0 && <Text style={s.muted}>When you move to another daf, its results are kept here.</Text>}
        {[...dafim].reverse().map((d) => (
          <View key={d.pageRef} style={{ paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.border }}>
            <Text style={[s.body, { fontWeight: '700' }]}>{d.pageRef}</Text>
            <Text style={s.muted}>
              {d.tested ? Math.round((d.mastered / d.tested) * 100) : 0}% mastered ({d.mastered}/{d.tested}) · coverage {d.tested}/{d.total} · Essential {d.essentialMastered}/{d.essentialTotal} · {d.start.slice(5)} → {d.end.slice(5)}
            </Text>
          </View>
        ))}
      </Card>

      <Card>
        <Text style={s.h2}>Difficult words ({difficult.length})</Text>
        {difficult.length === 0 && <Text style={s.muted}>None yet.</Text>}
        {difficult.map((w) => <WordRow key={w.id} w={w} />)}
      </Card>

      <Card>
        <Text style={s.h2}>Mastered words ({mastered.length})</Text>
        {mastered.length === 0 && <Text style={s.muted}>A word is mastered after enough correct typed answers on different days (see How it works).</Text>}
        {mastered.map((w) => <WordRow key={w.id} w={w} />)}
      </Card>
    </ScrollView>
  );
}

function WordRow({ w }: { w: WordProgress }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.border }}>
      <View style={{ flex: 1 }}>
        <Text style={s.body}>{w.meaningEn ?? w.meaningFr}</Text>
        <Text style={s.muted}>✓ {w.right} · ≈ {w.close} · ✗ {w.wrong} · {stageOf(w)}</Text>
      </View>
      <Text style={{ fontSize: 20, marginLeft: 8 }}>{w.he}</Text>
    </View>
  );
}
