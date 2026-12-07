import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Button, C, Card, ContextBox, Loading, Phrase, StageLine, WordCard, WordTags, s } from '../components/ui';
import {
  addHistory, Answer, getProgress, getSession, recordAnswer, Profile, QuizSession, QuizType, saveSession, WordProgress,
} from '../lib/progress';
import { prepareQuizShared, quizOrder } from '../lib/prepare';
import { gradeTyped, isUsualMeaning, otherMeaning } from '../lib/grading';
import { applyReview, editorToken, loadReviews, reviewKey, Reviews } from '../lib/corrections';
import { todayISO } from '../lib/storage';
import { getStudy, markCycleStarted, Mode, saveStudy, Study, stageOf, thresholds } from '../lib/study';
import type { WordEntry } from '../lib/words';

type Phase = 'loading' | 'error' | 'lesson' | 'question' | 'feedback' | 'results';

export default function QuizFlow({ profile, type, onExit }: { profile: Profile; type: QuizType; onExit: () => void }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [msg, setMsg] = useState('Preparing…');
  const [err, setErr] = useState('');
  const [session, setSession] = useState<QuizSession | null>(null);
  const [study, setStudy] = useState<Study | null>(null);
  const [progress, setProgress] = useState<Record<string, WordProgress>>({});
  const [reviews, setReviews] = useState<Reviews>({});
  const [editor, setEditor] = useState<string | null>(null);
  const [lessonIdx, setLessonIdx] = useState(0);
  const [qIdx, setQIdx] = useState(0);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<Answer | null>(null);
  const started = useRef(false);

  const start = async (forceNew = false) => {
    setPhase('loading');
    try {
      const [st, prog, c, ed] = await Promise.all([getStudy(profile.id), getProgress(profile.id), loadReviews(), editorToken()]);
      setStudy(st);
      setProgress(prog);
      setReviews(c);
      setEditor(ed);
      let sess = forceNew ? null : await getSession(profile.id, type);
      if (sess && sess.pageRef !== `${profile.page.tractate} ${profile.page.daf}` && !sess.answers.length) sess = null;
      if (sess && !sess.modes) sess = null; // prepared before the new rules
      if (!sess || (sess.finished && forceNew)) {
        sess = await prepareQuizShared(profile, type, setMsg);
        await saveSession(profile.id, sess);
      }
      setSession(sess);
      if (sess.finished) setPhase('results');
      else if (!sess.lessonDone && sess.lesson.length) { setLessonIdx(Math.min(sess.lessonIdx ?? 0, sess.lesson.length - 1)); setPhase('lesson'); }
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
  const st = study!;
  const order = quizOrder(sess);
  const t = (e: WordEntry) => thresholds(e, st);
  const modeOf = (e: WordEntry): Mode => sess.modes?.[e.id] ?? 'mcq';
  const title = type === 'daf' ? `This daf · ${sess.pageRef}` : 'Core vocabulary';
  // the expert review (authoritative for every user) decides the meaning in the cards and in the tests
  const fixed = (e: WordEntry) => applyReview(e, reviews[reviewKey(e)]);

  // ---------- lesson: only the new words ----------
  if (phase === 'lesson') {
    const lesson = sess.lesson.map((id) => sess.entries.find((e) => e.id === id)!).filter(Boolean);
    const e = lesson[lessonIdx];
    const lastOne = lessonIdx === lesson.length - 1;
    const go = async (i: number) => {
      setLessonIdx(i);
      const next = { ...sess, lessonIdx: i };
      setSession(next);
      await saveSession(profile.id, next); // so "Continue" on the home page comes back here
    };
    return (
      <ScrollView style={s.screen} contentContainerStyle={s.pad}>
        <Text style={s.muted}>
          Lesson · new word {lessonIdx + 1} / {lesson.length} · {e.kind === 'master' ? 'core vocabulary' : 'page term'}
        </Text>
        <WordCard key={e.id} e={e} frDefault={!!profile.showFr} review={reviews[reviewKey(e)]} editor={editor} onReviewed={setReviews} />
        <View style={[s.row, { gap: 8 }]}>
          <Button title="‹ Previous" kind="secondary" disabled={lessonIdx === 0} onPress={() => go(lessonIdx - 1)} style={{ flex: 1 }} />
          <Button
            title={lastOne ? 'Start the test' : 'Next ›'}
            style={{ flex: 1 }}
            onPress={async () => {
              if (!lastOne) return go(lessonIdx + 1);
              const next = { ...sess, lessonDone: true };
              await saveSession(profile.id, next);
              setSession(next);
              setQIdx(next.answers.length);
              setPhase('question');
            }}
          />
        </View>
        {sess.entries.length > lesson.length && (
          <Text style={[s.muted, { fontSize: 13, textAlign: 'center', marginTop: 8 }]}>
            {sess.entries.length - lesson.length} word{sess.entries.length - lesson.length === 1 ? '' : 's'} you have already met go straight to the test.
          </Text>
        )}
      </ScrollView>
    );
  }

  const submit = async (answer: string, mcqCorrect?: boolean) => {
    const e = order[qIdx];
    const mode = modeOf(e);
    setBusy(true);
    let a: Answer;
    if (mode === 'mcq') {
      a = { id: e.id, answer, score: mcqCorrect ? 1 : 0, verdict: mcqCorrect ? 'exact' : 'wrong' };
    } else {
      const g = await gradeTyped(fixed(e), answer);
      a = { id: e.id, answer, score: g.score, verdict: g.verdict };
    }
    const p = await recordAnswer(profile.id, e, sess.pageRef, mode, a.verdict, t(e));
    setProgress({ ...progress, [e.id]: p });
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
    const mode = modeOf(e);
    const checkup = stageOf(progress[e.id]) === 'mastered';
    return (
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
          <Text style={s.muted}>{title} · question {qIdx + 1} / {order.length}</Text>
          <Card>
            <Text style={s.word}>{e.he}</Text>
            <WordTags id={e.id} lang={e.lang} />
            <StageLine p={progress[e.id]} t={t(e)} checkup={checkup} />
            <Phrase e={e} translations={false} />
            <ContextBox key={e.id} e={e} translations={false} />
          </Card>
          <Text style={s.h2}>What does this mean?</Text>
          {mode === 'mcq' ? (
            (sess.options[e.id] ?? [e.meaningEn]).map((o) => (o === e.meaningEn ? fixed(e).meaningEn : o)).map((opt) => (
              <Pressable
                key={opt}
                disabled={busy}
                onPress={() => submit(opt, opt === fixed(e).meaningEn || opt === fixed(e).meaningFr || (!!fixed(e).altEn && opt === fixed(e).altEn))}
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
    const label = last.verdict === 'exact' ? 'Correct' : last.verdict === 'close' ? 'Close — counts neither for nor against' : 'Wrong — the count starts again';
    const lastQ = qIdx === order.length - 1;
    return (
      <ScrollView style={s.screen} contentContainerStyle={s.pad}>
        <Text style={[s.h2, { color }]}>{label}</Text>
        <Text style={s.muted}>Your answer: “{last.answer}”</Text>
        {last.verdict === 'exact' && !!otherMeaning(fixed(e), last.answer) && (
          <Text style={[s.body, { marginTop: 4 }]}>Another possible meaning is: “{otherMeaning(fixed(e), last.answer)}”</Text>
        )}
        {last.verdict === 'close' && isUsualMeaning(fixed(e), last.answer) && (
          <Text style={[s.body, { marginTop: 4 }]}>Here it means “{fixed(e).meaningEn}”; “{e.alsoEn}” is its usual meaning elsewhere.</Text>
        )}
        <View style={{ marginVertical: 6 }}>
          <StageLine p={progress[e.id]} t={t(e)} after />
        </View>
        <WordCard key={e.id} e={e} frDefault={!!profile.showFr} review={reviews[reviewKey(e)]} editor={editor} onReviewed={setReviews} />
        <Button
          title={lastQ ? 'See the result' : 'Next question'}
          onPress={async () => {
            if (!lastQ) {
              setQIdx(qIdx + 1);
              setPhase('question');
              return;
            }
            const total = sess.answers.reduce((x, a) => x + a.score, 0);
            await addHistory(profile.id, { type, date: todayISO(), pageRef: sess.pageRef, mode: 'mixed', score: total, total: sess.entries.length, answers: sess.answers });
            if (type === 'core') {
              const fresh = await getStudy(profile.id);
              if (markCycleStarted(fresh)) await saveStudy(profile.id, fresh);
            }
            const done = { ...sess, finished: true };
            await saveSession(profile.id, done);
            setSession(done);
            setPhase('results');
          }}
        />
      </ScrollView>
    );
  }

  // ---------- result ----------
  const total = sess.answers.reduce((x, a) => x + a.score, 0);
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>Score: {fmt(total)} / {sess.entries.length}</Text>
      <Text style={s.muted}>{title}</Text>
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
            <Text style={s.body}>{fixed(e).meaningEn}</Text>
            {!!profile.showFr && !!fixed(e).meaningFr && <Text style={[s.muted, { fontStyle: 'italic' }]}>{fixed(e).meaningFr}</Text>}
            <Text style={s.muted}>Your answer: {a.answer}</Text>
            <StageLine p={progress[e.id]} t={t(e)} after small />
          </Card>
        );
      })}
      <Button title="Home" onPress={onExit} />
    </ScrollView>
  );
}

const fmt = (n: number) => (Math.round(n * 100) / 100).toString();
