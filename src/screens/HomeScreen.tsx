import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { Button, C, Card, s, TagLegend } from '../components/ui';
import { getHistory, getProgress, getSession, isDifficult, isMastered, modeForToday, Profile, QuizSession } from '../lib/progress';
import { frName } from '../data/tractates';
import { loadSettings, translatorReady } from '../lib/settings';

export type Go = 'pagePicker' | 'reader' | 'quiz' | 'progress' | 'settings' | 'profiles';

export default function HomeScreen({ profile, go }: { profile: Profile; go: (r: Go) => void }) {
  const [session, setSession] = useState<QuizSession | null>(null);
  const [stats, setStats] = useState({ mastered: 0, difficult: 0, quizzes: 0 });
  const [keysOk, setKeysOk] = useState(true);

  const refresh = useCallback(async () => {
    setSession(await getSession(profile.id));
    const p = Object.values(await getProgress(profile.id));
    const h = await getHistory(profile.id);
    setStats({ mastered: p.filter(isMastered).length, difficult: p.filter(isDifficult).length, quizzes: h.length });
    const st = await loadSettings();
    setKeysOk(!!st.claudeKey.trim() && translatorReady(st));
  }, [profile.id]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const mode = modeForToday();
  const quizLabel = session?.finished
    ? 'Quiz du jour terminé — nouveau quiz'
    : session
      ? 'Reprendre le quiz du jour'
      : 'Commencer le quiz du jour';

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>Bonjour {profile.name}</Text>
      <Text style={s.muted}>
        {stats.mastered} mots maîtrisés · {stats.difficult} difficiles · {stats.quizzes} quiz
      </Text>

      <Card style={{ marginTop: 16 }}>
        <Text style={s.muted}>Page étudiée</Text>
        <Text style={[s.h2, { marginTop: 2 }]}>
          {frName(profile.page.tractate)} {profile.page.daf}
        </Text>
        <Button title="Changer de page" kind="secondary" onPress={() => go('pagePicker')} />
        <Button title="Lire la page (Sefaria)" kind="secondary" onPress={() => go('reader')} />
      </Card>

      <Card>
        <Text style={s.h2}>Quiz quotidien : 10 mots</Text>
        <Text style={s.body}>
          5 mots de la liste principale et 5 mots de la page, avec une leçon avant le test.
        </Text>
        <Text style={[s.muted, { marginTop: 6 }]}>
          Aujourd’hui : {mode === 'mcq' ? 'choix multiples (dimanche et lundi)' : 'réponse écrite en français'}
        </Text>
        {!keysOk && (
          <Text style={{ color: C.bad, marginTop: 8 }}>
            Ajoutez votre clé Claude et votre clé DeepL ou Google dans Réglages avant le premier quiz.
          </Text>
        )}
        <Button title={quizLabel} onPress={() => go('quiz')} style={{ marginTop: 10 }} />
      </Card>

      <Card>
        <TagLegend />
      </Card>

      <Button title="Mon progrès" kind="secondary" onPress={() => go('progress')} />
      <Button title="Réglages" kind="secondary" onPress={() => go('settings')} />
      <Button title="Changer de profil" kind="ghost" onPress={() => go('profiles')} />
    </ScrollView>
  );
}
