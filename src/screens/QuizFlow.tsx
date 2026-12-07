import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Button, C, Card, ContextBox, Loading, Phrase, WordCard, WordTags, s } from '../components/ui';
import {
  addHistory, Answer, getSession, recordAnswer, Profile, QuizSession, QuizType, saveSession,
} from '../lib/progress';
import { prepareQuizShared, quizOrder } from '../lib/prepare';
import { gradeTyped } from '../lib/grading';
import { todayISO } from '../lib/storage';

type Phase = 'loading' | 'error' | 'lesson' | 'question' | 'feedback' | 'results';

export default function QuizFlow({ profile, type, onExit }: { profile: Profile; type: QuizType; onExit: () => void }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [msg, setMsg] = useState('Preparing…');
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
      let sess = forceNew ? null : await getSession(profile.id, type);
      if (sess && sess.pageRef !== `${profile.page.tractate} ${profile.page.daf}` && !sess.answers.length) sess = null;
      if (!sess || (sess.finished && forceNew)) {
        sess = await prepareQuizShared(profile, type, setMsg);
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
        <Button title="Try again" onPress={() => start()} />
        <Button title="Back" kind="ghost" onPress={onExit} />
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
          Lesson · word {lessonIdx + 1} / {sess.entries.length} · {e.kind === 'master' ? 'master list' : 'page word'}
        </Text>
        <WordCard key={e.id} e={e} frDefault={!!profile.showFr} />
        <View style={[s.row, { gap: 8 }]}>
          <Button title="‹ Previous" kind="secondary" disabled={lessonIdx === 0} onPress={() => setLessonIdx(lessonIdx - 1)} style={{ flex: 1 }} />
          <Button
            title={lastOne ? 'Start the test' : 'Next ›'}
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
            <WordTags id={e.id} lang={e.lang} />
            <Phrase e={e} translations={false} />
            <ContextBox key={e.id} e={e} translations={false} />
          </Card>
          <Text style={s.h2}>What does this mean?</Text>
          {sess.mode === 'mcq' ? (
            (sess.options[e.id] ?? [e.meaningEn]).map((opt) => (
              <Pressable
                key={opt}
                disabled={busy}
                onPress={() => submit(opt, opt === e.meaningEn || opt === e.meaningFr)}
                style={({ pressed }) => [s.card, { paddingVertical: 14, opacity: pressed ? 0.6 : 1 }]}
              >
                <Text style={s.body}>{opt}</Text>
              </Pressable>
            ))
          ) : (
            <>
              <TextInput
                style={s.input}
                placeholder="Meaning in English"
                value={typed}
                onChangeText={setTyped}
                autoCorrect={false}
                autoFocus
                onSubmitEditing={() => typed.trim() && submit(typed)}
              />
              <Button title={busy ? 'Checking…' : 'Check'} disabled={busy || !typed.trim()} onPress={() => submit(typed)} />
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
    const label = last.verdict === 'exact' ? 'Correct: 1 point' : last.verdict === 'close' ? 'Close: 0.75 point — to review' : 'Wrong: 0 points — to review';
    const lastQ = qIdx === order.length - 1;
    return (
      <ScrollView style={s.screen} contentContainerStyle={s.pad}>
        <Text style={[s.h2, { color }]}>{label}</Text>
        <Text style={s.muted}>Your answer: “{last.answer}”</Text>
        <WordCard key={e.id} e={e} frDefault={!!profile.showFr} />
        <Button
          title={lastQ ? 'See the result' : 'Next question'}
          onPress={async () => {
            if (!lastQ) {
              setQIdx(qIdx + 1);
              setPhase('question');
              return;
            }
            const total = sess.answers.reduce((t, a) => t + a.score, 0);
            await addHistory(profile.id, { type, date: todayISO(), pageRef: sess.pageRef, mode: sess.mode, score: total, total: sess.entries.length, answers: sess.answers });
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
      <Text style={s.muted}>{type === 'daf' ? `This daf · ${sess.pageRef}` : 'Core vocabulary'} · {sess.mode === 'mcq' ? 'multiple choice' : 'typed answer'}</Text>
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
            <View style={{ alignItems: 'flex-start' }}><WordTags id={e.id} lang={e.lang} /></View>
            <Text style={s.body}>{e.meaningEn}</Text>
            {!!profile.showFr && <Text style={[s.muted, { fontStyle: 'italic' }]}>{e.meaningFr}</Text>}
            <Text style={s.muted}>Your answer: {a.answer}</Text>
          </Card>
        );
      })}
      <Button title="New quiz" kind="secondary" onPress={() => start(true)} />
      <Button title="Home" onPress={onExit} />
    </ScrollView>
  );
}

const fmt = (n: number) => (Math.round(n * 100) / 100).toString();
