import React, { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { C, Card, s } from '../components/ui';
import { getHistory, getProgress, isDifficult, isMastered, Profile, QuizResult, WordProgress } from '../lib/progress';

export default function ProgressScreen({ profile }: { profile: Profile }) {
  const [history, setHistory] = useState<QuizResult[]>([]);
  const [words, setWords] = useState<WordProgress[]>([]);

  useEffect(() => {
    getHistory(profile.id).then(setHistory);
    getProgress(profile.id).then((p) => setWords(Object.values(p)));
  }, [profile.id]);

  const mastered = words.filter(isMastered).sort((a, b) => b.box - a.box);
  const difficult = words.filter(isDifficult).sort((a, b) => b.wrong + b.close - (a.wrong + a.close));
  const recent = history.slice(-14);
  const avg = history.length ? history.reduce((t, h) => t + h.score / h.total, 0) / history.length : 0;

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>Progrès de {profile.name}</Text>
      <Text style={s.muted}>
        {history.length} quiz · moyenne {Math.round(avg * 100)} % · {words.length} mots vus
      </Text>

      <Card style={{ marginTop: 12 }}>
        <Text style={s.h2}>Scores des derniers quiz</Text>
        {recent.length === 0 && <Text style={s.muted}>Aucun quiz pour l’instant.</Text>}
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
        <Text style={s.h2}>Mots difficiles ({difficult.length})</Text>
        {difficult.length === 0 && <Text style={s.muted}>Aucun pour l’instant.</Text>}
        {difficult.map((w) => <WordRow key={w.id} w={w} />)}
      </Card>

      <Card>
        <Text style={s.h2}>Mots maîtrisés ({mastered.length})</Text>
        {mastered.length === 0 && <Text style={s.muted}>Un mot est maîtrisé après 3 bonnes réponses espacées.</Text>}
        {mastered.map((w) => <WordRow key={w.id} w={w} />)}
      </Card>
    </ScrollView>
  );
}

function WordRow({ w }: { w: WordProgress }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.border }}>
      <View style={{ flex: 1 }}>
        <Text style={s.body}>{w.meaningFr}</Text>
        <Text style={s.muted}>✓ {w.right} · ≈ {w.close} · ✗ {w.wrong} · prochaine révision {w.due.slice(5)}</Text>
      </View>
      <Text style={{ fontSize: 20, marginLeft: 8 }}>{w.he}</Text>
    </View>
  );
}
