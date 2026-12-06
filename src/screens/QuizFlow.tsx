import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Button, C, Card, HebrewSentence, Loading, TagLegend, WordCard, WordTags, s } from '../components/ui';
import {
  addHistory, Answer, getSession, recordAnswer, Profile, QuizSession, saveSession,
} from '../lib/progress';
import { prepareQuizShared, quizOrder } from '../lib/prepare';
import { gradeTyped } from '../lib/grading';
import { todayISO } from '../lib/storage';
import { loadSettings, translatorReady } from '../lib/settings';

type Phase = 'loading' | 'error' | 'lesson' | 'question' | 'feedback' | 'results';

export default function QuizFlow({ profile, onExit }: { profile: Profile; onExit: () => void }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [msg, setMsg] = useState('Préparation…');
  const [err, setErr] = useState('');
  const [session, setSession] = useState<QuizSession | null>(null);
  const [lessonIdx, setLessonIdx] = useState(0);
  const [qIdx, setQIdx] = useState(0);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<Answer | null>(null);
  const started = useRef(false);

  const start = async (forceNew = false) => {
    setPhase('loading');
    try {
      const st = await loadSettings();
      if (!st.claudeKey.trim() || !translatorReady(st)) {
        throw new Error('Ajoutez la clé Claude et la clé DeepL ou Google dans Réglages.');
      }
      let sess = forceNew ? null : await getSession(profile.id);
      if (sess && sess.pageRef !== `${profile.page.tractate} ${profile.page.daf}` && !sess.answers.length) sess = null;
      if (!sess || (sess.finished && forceNew)) {
        sess = await prepareQuizShared(profile, setMsg);
        await saveSession(profile.id, sess);
      }
      setSession(sess);
      if (sess.finished) setPhase('results');
      else if (!sess.lessonDone) { setLessonIdx(0); setPhase('lesson'); }
      else { setQIdx(sess.answers.length); setPhase('question'); }
    } catch (e: any) {
      setErr(String(e?.message ?? e));
      setPhase('error');
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    start();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (phase === 'loading') return <Loading message={msg} />;
  if (phase === 'error') {
    return (
      <View style={s.center}>
        <Text style={{ color: C.bad, textAlign: 'center', marginBottom: 16 }}>{err}</Text>
        <Button title="Réessayer" onPress={() => start()} />
        <Button title="Retour" kind="ghost" onPress={onExit} />
      </View>
    );
  }
  const sess = session!;
  const order = quizOrder(sess);

  // ---------- leçon ----------
  if (phase === 'lesson') {
    const e = sess.entries[lessonIdx];
    const lastOne = lessonIdx === sess.entries.length - 1;
    return (
      <ScrollView style={s.screen} contentContainerStyle={s.pad}>
        <Text style={s.muted}>
          Leçon · mot {lessonIdx + 1} / {sess.entries.length} · {e.kind === 'master' ? 'liste principale' : 'mot de la page'}
        </Text>
        <WordCard e={e} />
        <View style={[s.row, { gap: 8 }]}>
          <Button title="‹ Précédent" kind="secondary" disabled={lessonIdx === 0} onPress={() => setLessonIdx(lessonIdx - 1)} style={{ flex: 1 }} />
          <Button
            title={lastOne ? 'Commencer le test' : 'Suivant ›'}
            style={{ flex: 1 }}
            onPress={async () => {
              if (!lastOne) return setLessonIdx(lessonIdx + 1);
              const next = { ...sess, lessonDone: true };
              await saveSession(profile.id, next);
              setSession(next);
              setQIdx(next.answers.length);
              setPhase('question');
            }}
          />
        </View>
        <Card style={{ marginTop: 12 }}>
          <TagLegend />
        </Card>
      </ScrollView>
    );
  }

  const submit = async (answer: string, mcqCorrect?: boolean) => {
    const e = order[qIdx];
    setBusy(true);
    let a: Answer;
    if (sess.mode === 'mcq') {
      a = { id: e.id, answer, score: mcqCorrect ? 1 : 0, verdict: mcqCorrect ? 'exact' : 'wrong' };
    } else {
      const g = await gradeTyped(e, answer);
      a = { id: e.id, answer, score: g.score, verdict: g.verdict };
    }
    await recordAnswer(profile.id, e, sess.pageRef, a.score);
    const next = { ...sess, answers: [...sess.answers, a] };
    await saveSession(profile.id, next);
    setSession(next);
    setLast(a);
    setTyped('');
    setBusy(false);
    setPhase('feedback');
  };

  // ---------- question ----------
  if (phase === 'question') {
    const e = order[qIdx];
    return (
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
          <Text style={s.muted}>Question {qIdx + 1} / {order.length}</Text>
          <Card>
            <Text style={s.word}>{e.he}</Text>
            <WordTags id={e.id} />
            <HebrewSentence text={e.sentenceHe} start={e.hlStart} end={e.hlEnd} size={18} />
            <Text style={[s.muted, { marginTop: 6 }]}>{e.ref}</Text>
          </Card>
          <Text style={s.h2}>Que signifie ce mot ?</Text>
          {sess.mode === 'mcq' ? (
            (sess.options[e.id] ?? [e.meaningFr]).map((opt) => (
              <Pressable
                key={opt}
                disabled={busy}
                onPress={() => submit(opt, opt === e.meaningFr)}
                style={({ pressed }) => [s.card, { paddingVertical: 14, opacity: pressed ? 0.6 : 1 }]}
              >
                <Text style={s.body}>{opt}</Text>
              </Pressable>
            ))
          ) : (
            <>
              <TextInput
                style={s.input}
                placeholder="Traduction en français"
                value={typed}
                onChangeText={setTyped}
                autoCorrect={false}
                autoFocus
                onSubmitEditing={() => typed.trim() && submit(typed)}
              />
              <Button title={busy ? 'Correction…' : 'Valider'} disabled={busy || !typed.trim()} onPress={() => submit(typed)} />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ---------- correction ----------
  if (phase === 'feedback' && last) {
    const e = order[qIdx];
    const color = last.verdict === 'exact' ? C.good : last.verdict === 'close' ? C.mid : C.bad;
    const label = last.verdict === 'exact' ? 'Exact : 1 point' : last.verdict === 'close' ? 'Proche : 0,75 point — à revoir' : 'Faux : 0 point — à revoir';
    const lastQ = qIdx === order.length - 1;
    return (
      <ScrollView style={s.screen} contentContainerStyle={s.pad}>
        <Text style={[s.h2, { color }]}>{label}</Text>
        <Text style={s.muted}>Votre réponse : « {last.answer} »</Text>
        <WordCard e={e} />
        <Button
          title={lastQ ? 'Voir le résultat' : 'Question suivante'}
          onPress={async () => {
            if (!lastQ) {
              setQIdx(qIdx + 1);
              setPhase('question');
              return;
            }
            const total = sess.answers.reduce((t, a) => t + a.score, 0);
            await addHistory(profile.id, { date: todayISO(), pageRef: sess.pageRef, mode: sess.mode, score: total, total: sess.entries.length, answers: sess.answers });
            const done = { ...sess, finished: true };
            await saveSession(profile.id, done);
            setSession(done);
            setPhase('results');
          }}
        />
      </ScrollView>
    );
  }

  // ---------- résultat ----------
  const total = sess.answers.reduce((t, a) => t + a.score, 0);
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>Score : {fmt(total)} / {sess.entries.length}</Text>
      <Text style={s.muted}>{sess.pageRef} · {sess.mode === 'mcq' ? 'choix multiples' : 'réponse écrite'}</Text>
      {sess.answers.map((a) => {
        const e = sess.entries.find((x) => x.id === a.id);
        if (!e) return null;
        const color = a.verdict === 'exact' ? C.good : a.verdict === 'close' ? C.mid : C.bad;
        return (
          <Card key={a.id}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={{ fontSize: 22 }}>{e.he}</Text>
              <Text style={{ color, fontWeight: '700' }}>{fmt(a.score)}</Text>
            </View>
            <View style={{ alignItems: 'flex-start' }}><WordTags id={e.id} /></View>
            <Text style={s.body}>{e.meaningFr}</Text>
            <Text style={s.muted}>« {e.meaningEn} » · votre réponse : {a.answer}</Text>
          </Card>
        );
      })}
      <Button title="Nouveau quiz" kind="secondary" onPress={() => start(true)} />
      <Button title="Accueil" onPress={onExit} />
    </ScrollView>
  );
}

const fmt = (n: number) => (Math.round(n * 100) / 100).toString().replace('.', ',');
