import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { AltSentence, Button, C, Card, ContextBox, EditPill, InfoDot, Loading, Phrase, StageLine, WordCard, WordTags, s } from '../components/ui';
import {
  addHistory, Answer, getProgress, getSession, recordWith, Profile, QuizSession, QuizType, saveSession, WordProgress,
} from '../lib/progress';
import { optionsFor, prepareQuizShared, quizOrder } from '../lib/prepare';
import { gradeTyped, normFr } from '../lib/grading';
import { Reviews, editorToken, loadReviews, reviewKey } from '../lib/corrections';
import { todayISO } from '../lib/storage';
import { Ask, applyAnswer, applyCheck, applyPart, askFor, getStudy, markCycleStarted, Mode, modeForAsk, saveStudy, Study, stageOf, thresholds, Verdict } from '../lib/study';
import { altTexts, meaningLabel, otherMeaningGiven, partEntry } from '../lib/ask';
import {
  LEX_BY_N, LexDecisions, LexEvidence, LexInfo, LexSources, lexEntry, lexEvidence, lexId, lexInfo, lexSources, loadDecisions,
} from '../lib/lexicon';
import { Target, dafView, pageOfRef, validatedIndex } from '../lib/edit';
import { preparedPage } from '../lib/prepared';
import type { WordEntry } from '../lib/words';
import { EditCard, Saved } from './EditCard';
import { DictionarySheet } from './LexPanels';

type Phase = 'loading' | 'error' | 'lesson' | 'question' | 'feedback' | 'results';
type Last = Answer & { other?: string | null; part: number };
type EditData = { decisions: LexDecisions; reviews: Reviews; info: Record<string, LexInfo>; sources: Record<string, LexSources>; evidence: Record<string, LexEvidence> };

const LETTERS = ['A', 'B', 'C'];

export default function QuizFlow({ profile, type, onExit }: { profile: Profile; type: QuizType; onExit: () => void }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [checkNote, setCheckNote] = useState<number | null>(null);
  const [msg, setMsg] = useState('Preparing…');
  const [err, setErr] = useState('');
  const [session, setSession] = useState<QuizSession | null>(null);
  const [study, setStudy] = useState<Study | null>(null);
  const [progress, setProgress] = useState<Record<string, WordProgress>>({});
  const [editor, setEditor] = useState<string | null>(null);
  const [evidence, setEvidence] = useState<Record<string, LexEvidence>>({});
  const [dict, setDict] = useState<WordEntry | null>(null);
  const [lessonIdx, setLessonIdx] = useState(0);
  const [qIdx, setQIdx] = useState(0);
  const [typed, setTyped] = useState('');
  const [many, setMany] = useState<string[]>([]); // mastery check: one answer per sentence
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<Last | null>(null);
  const [editing, setEditing] = useState<{ target: Target; entry: WordEntry; data: EditData } | null>(null);
  const started = useRef(false);

  const start = async (forceNew = false) => {
    setPhase('loading');
    try {
      const [st, prog, ed] = await Promise.all([getStudy(profile.id), getProgress(profile.id), editorToken()]);
      setStudy(st);
      setProgress(prog);
      setEditor(ed);
      if (type === 'core') lexEvidence().then(setEvidence).catch(() => undefined);
      let sess = forceNew ? null : await getSession(profile.id, type);
      if (sess && sess.pageRef !== `${profile.page.tractate} ${profile.page.daf}` && !sess.answers.length) sess = null;
      if (sess && (!sess.modes || !sess.asks)) sess = null; // prepared before the new rules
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

  const order = useMemo(() => (session ? quizOrder(session) : []), [session]);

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
  const t = (e: WordEntry) => thresholds(e, st);
  const askOf = (e: WordEntry): Ask => sess.asks?.[e.id] ?? { part: 0 };
  const modeOf = (e: WordEntry): Mode => sess.modes?.[e.id] ?? 'mcq';
  const title = type === 'daf' ? `This daf · ${sess.pageRef}` : 'Core vocabulary';
  const dictFor = (e: WordEntry) => {
    const ev = e.coreN != null && e.kind === 'master' ? evidence[e.coreN] : undefined;
    return ev && (ev.frank?.length || ev.jas) ? () => setDict(e) : undefined;
  };

  // ---------- ✎ Edit (editor mode): the same edit card, then back to the same place ----------
  const openEdit = async (e: WordEntry) => {
    if (!editor) return;
    setBusy(true);
    try {
      const [decisions, reviews, info, sources, ev] = await Promise.all([loadDecisions(true), loadReviews(), lexInfo(), lexSources(), lexEvidence()]);
      let target: Target;
      if (e.kind === 'master' && e.coreN != null) target = { kind: 'core', n: e.coreN };
      else {
        const page = await preparedPage(pageOfRef(e.ref)).catch(() => null);
        const raw = page?.page.find((x) => x.id === e.id) ?? { ...e, meaningEn: e.sefariaEn ?? e.meaningEn };
        target = { kind: 'daf', e: raw };
      }
      setEditing({ target, entry: e, data: { decisions, reviews, info, sources, evidence: ev } });
    } finally {
      setBusy(false);
    }
  };
  const closeEdit = async () => {
    if (!editing) return;
    const { target, entry, data } = editing;
    setEditing(null);
    let fresh: WordEntry | null = null;
    if (target.kind === 'core') fresh = lexEntry(LEX_BY_N.get(target.n)!, data.info[target.n], data.decisions[target.n]);
    else fresh = dafView(target.e, data.reviews, validatedIndex(data.decisions, data.reviews));
    if (!fresh) return;
    const entries = sess.entries.map((x) => (x.id === entry.id ? fresh! : x));
    let next: QuizSession = { ...sess, entries };
    // a question not answered yet is asked again with the new meaning (its choices made again)
    if (!sess.answers.some((a) => a.id === entry.id)) {
      const ask = askFor(progress[entry.id], altTexts(fresh));
      const mode = modeForAsk(progress[entry.id], ask, altTexts(fresh));
      const opts = optionsFor([fresh], { [fresh.id]: ask }, { [fresh.id]: mode }, entries);
      next = { ...next, asks: { ...(sess.asks ?? {}), [fresh.id]: ask }, modes: { ...sess.modes, [fresh.id]: mode }, options: { ...sess.options, ...opts } };
    }
    setSession(next);
    await saveSession(profile.id, next);
  };
  const editModal = editing && editor ? (
    <Modal visible animationType="slide" onRequestClose={closeEdit}>
      <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: Platform.OS === 'ios' ? 44 : 0 }}>
        <EditCard
          target={editing.target}
          token={editor}
          decisions={editing.data.decisions}
          reviews={editing.data.reviews}
          validated={validatedIndex(editing.data.decisions, editing.data.reviews)}
          info={editing.target.kind === 'core' ? editing.data.info[editing.target.n] : undefined}
          src={editing.target.kind === 'core' ? editing.data.sources[editing.target.n] : undefined}
          ev={editing.target.kind === 'core' ? editing.data.evidence[editing.target.n] : undefined}
          top={<Text style={[s.muted, { textAlign: 'center' }]}>Edit · back to the same {phase === 'lesson' ? 'card' : 'question'} after</Text>}
          nextText="then back to the test"
          modal
          onSaved={(x: Saved) => setEditing((cur) => (cur ? { ...cur, data: { ...cur.data, ...(x.decisions ? { decisions: x.decisions } : {}), ...(x.reviews ? { reviews: x.reviews } : {}) } } : cur))}
          onSkip={closeEdit}
          onConfirmed={closeEdit}
        />
      </View>
    </Modal>
  ) : null;
  const dictSheet = dict && dict.coreN != null && evidence[dict.coreN] ? <DictionarySheet ev={evidence[dict.coreN]} word={dict.he} onClose={() => setDict(null)} /> : null;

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
          Lesson · new word {lessonIdx + 1} / {lesson.length} · {e.kind === 'master' ? '★ Core' : 'daf term'}
        </Text>
        <WordCard key={e.id} e={e} frDefault={!!profile.showFr} onEdit={editor ? () => openEdit(e) : undefined} dictionary={dictFor(e)} />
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
        {editModal}
        {dictSheet}
      </ScrollView>
    );
  }

  /** Saves one answer: the word's journey, and a Core word met on a daf counts for the Core word too. */
  const record = async (e: WordEntry, ask: Ask, a: Answer, verdicts: Verdict[], mode: Mode) => {
    const alts = altTexts(e);
    const update = (p: WordProgress) => ('check' in ask
      ? applyCheck(p, alts, verdicts)
      : alts.length ? applyPart(p, ask.part, alts, mode, verdicts[0], t(e)) : applyAnswer(p, mode, verdicts[0], t(e)));
    let all = await recordWith(profile.id, e, sess.pageRef, a.verdict, update);
    // a Core word met on the daf: the answer always counts for the Core word too (owner, 2026-12-13); a word not
    // started yet begins its Core journey here and joins the current Core cycle at once, to reinforce it
    if (type === 'daf' && e.coreN != null && !('check' in ask)) {
      const [decisions, info] = await Promise.all([loadDecisions(), lexInfo()]);
      const core = lexEntry(LEX_BY_N.get(e.coreN)!, info[e.coreN], decisions[e.coreN]);
      if (core) {
        const coreAlts = altTexts(core);
        const part = normFr(core.meaningEn) === normFr(e.meaningEn) ? 0 : coreAlts.findIndex((x) => normFr(x) === normFr(e.meaningEn)) + 1;
        if (part > 0 || normFr(core.meaningEn) === normFr(e.meaningEn)) {
          const tc = { mcq: st.core.mcq, typed: st.core.typed };
          all = await recordWith(profile.id, core, sess.pageRef, a.verdict, (p) => (coreAlts.length
            ? applyPart(p, part, coreAlts, mode, verdicts[0], tc)
            : applyAnswer(p, mode, verdicts[0], tc)));
          const fresh = await getStudy(profile.id);
          if (fresh.cycle && !fresh.cycle.active.includes(core.id) && stageOf(all[core.id]) !== 'mastered') {
            fresh.cycle = { ...fresh.cycle, active: [...fresh.cycle.active, core.id] };
            await saveStudy(profile.id, fresh);
          }
        }
      }
    }
    setProgress(all);
    const next = { ...sess, answers: [...sess.answers, a] };
    await saveSession(profile.id, next);
    setSession(next);
  };

  const submit = async (answer: string, mcqCorrect?: boolean, idk = false) => {
    const e = order[qIdx];
    const ask = askOf(e);
    const part = 'check' in ask ? 0 : ask.part;
    const pe = partEntry(e, part);
    const mode = modeOf(e);
    setBusy(true);
    let v: Verdict = 'wrong';
    let other: string | null = null;
    if (idk) v = 'wrong';
    else if (mode === 'mcq') v = mcqCorrect ? 'exact' : 'wrong';
    else {
      v = (await gradeTyped(pe, answer)).verdict;
      other = v !== 'exact' ? otherMeaningGiven(e, part, answer) : null;
      if (other) v = 'close'; // another real meaning of this word: close, with an explanation
    }
    const a: Answer = { id: e.id, answer: idk ? '' : answer, score: v === 'exact' ? 1 : v === 'close' ? 0.75 : 0, verdict: v, ask, ...(idk ? { idk } : {}) };
    await record(e, ask, a, [v], mode);
    setLast({ ...a, other, part });
    setTyped('');
    setBusy(false);
    setPhase('feedback');
  };

  const submitCheck = async (idk = false) => {
    const e = order[qIdx];
    const n = (e.alts?.length ?? 0) + 1;
    setBusy(true);
    const verdicts: Verdict[] = [];
    for (let k = 0; k < n; k++) {
      const ans = idk ? '' : (many[k] ?? '').trim();
      let v: Verdict = ans ? (await gradeTyped(partEntry(e, k), ans)).verdict : 'wrong';
      if (v !== 'exact' && ans && otherMeaningGiven(e, k, ans)) v = 'wrong'; // mixing the meanings up is what the check tests
      verdicts.push(v);
    }
    const all = verdicts.every((v) => v === 'exact') ? 'exact' : verdicts.some((v) => v === 'wrong') ? 'wrong' : 'close';
    const a: Answer = {
      id: e.id, answer: idk ? '' : many.slice(0, n).map((x, k) => `${LETTERS[k]}: ${x ?? ''}`).join(' · '),
      score: verdicts.filter((v) => v === 'exact').length / n, verdict: all, ask: { check: true }, parts: verdicts, ...(idk ? { idk } : {}),
    };
    await record(e, { check: true }, a, verdicts, 'typed');
    setLast({ ...a, part: 0 });
    setMany([]);
    setBusy(false);
    setPhase('feedback');
  };

  // ---------- question ----------
  if (phase === 'question') {
    const e = order[qIdx];
    const ask = askOf(e);
    const mode = modeOf(e);
    const checkup = stageOf(progress[e.id]) === 'mastered';
    if ('check' in ask) {
      const n = (e.alts?.length ?? 0) + 1;
      const ready = Array.from({ length: n }, (_, k) => (many[k] ?? '').trim()).every(Boolean);
      return (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={s.muted}>{title} · question {qIdx + 1} / {order.length}</Text>
              {editor && <EditPill onPress={() => openEdit(e)} />}
            </View>
            <Card>
              <Text style={s.word}>{e.he}</Text>
              <WordTags id={e.id} lang={e.lang} />
              <Text style={{ textAlign: 'center', color: C.gold, fontWeight: '700' }}>{checkup ? 'Check-up · ' : ''}Mastery check</Text>
              <Text style={[s.body, { textAlign: 'center', marginTop: 4 }]}>This word has {n} meanings. What does it mean in each sentence?</Text>
            </Card>
            {Array.from({ length: n }, (_, k) => {
              const pe = partEntry(e, k);
              return (
                <Card key={k}>
                  <Text style={{ fontWeight: '700', color: C.accent }}>Sentence {LETTERS[k]}</Text>
                  <AltSentence a={{ ref: pe.ref, he: pe.sentenceHe, hlStart: pe.hlStart, hlEnd: pe.hlEnd, enHtml: '' }} translations={false} />
                  <TextInput style={s.input} placeholder={`Meaning in sentence ${LETTERS[k]}`} value={many[k] ?? ''} autoCorrect={false}
                    onChangeText={(v) => { const x = [...many]; x[k] = v; setMany(x); }} />
                </Card>
              );
            })}
            <Button title={busy ? 'Checking…' : 'Check'} disabled={busy || !ready} onPress={() => submitCheck()} />
            <Button title="I don’t know" kind="ghost" disabled={busy} onPress={() => submitCheck(true)} />
            {editModal}
          </ScrollView>
        </KeyboardAvoidingView>
      );
    }
    const pe = partEntry(e, ask.part);
    const tag = meaningLabel(e, ask.part);
    return (
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={s.muted}>{title} · question {qIdx + 1} / {order.length}</Text>
            {editor && <EditPill onPress={() => openEdit(e)} />}
          </View>
          <Card>
            <Text style={s.word}>{e.he}</Text>
            <WordTags id={e.id} lang={e.lang} />
            <StageLine p={progress[e.id]} t={t(e)} checkup={checkup} />
            {!!tag && <Text style={{ textAlign: 'center', color: C.sandInk, fontWeight: '700', fontSize: 13 }}>{tag}</Text>}
            <Phrase e={pe} translations={false} />
            <ContextBox key={`${e.id}-${ask.part}`} e={pe} translations={false} />
          </Card>
          <Text style={s.h2}>What does this mean{tag ? ' in this sentence' : ''}?</Text>
          {mode === 'mcq' ? (
            (sess.options[e.id] ?? [pe.meaningEn]).map((opt) => (
              <Pressable
                key={opt}
                disabled={busy}
                onPress={() => submit(opt, normFr(opt) === normFr(pe.meaningEn))}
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
          <Button title="I don’t know" kind="ghost" disabled={busy} onPress={() => submit('', false, true)} />
          {editModal}
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ---------- correction ----------
  if (phase === 'feedback' && last) {
    const e = order[qIdx];
    const color = last.verdict === 'exact' ? C.good : last.verdict === 'close' ? C.mid : C.bad;
    const label = last.idk ? 'Not known yet — it will come back sooner'
      : last.verdict === 'exact' ? 'Correct' : last.verdict === 'close' ? 'Close — counts neither for nor against' : 'Wrong — the count starts again';
    const lastQ = qIdx === order.length - 1;
    const isCheck = !!last.ask && 'check' in last.ask;
    const pe = partEntry(e, last.part);
    return (
      <ScrollView style={s.screen} contentContainerStyle={s.pad}>
        <View style={[s.row, { justifyContent: 'space-between', gap: 8 }]}>
          <Text style={[s.h2, { color, flex: 1 }]}>{label}</Text>
          {editor && <EditPill onPress={() => openEdit(e)} />}
        </View>
        {!last.idk && !isCheck && <Text style={s.muted}>Your answer: “{last.answer}”</Text>}
        {!!last.other && (
          <Text style={[s.body, { marginTop: 4 }]}>Here it means “{pe.meaningEn}”; “{last.other}” is another meaning of this word.</Text>
        )}
        {last.verdict === 'close' && !last.other && !!pe.alsoEn && (
          <Text style={[s.body, { marginTop: 4 }]}>Here it means “{pe.meaningEn}”; “{pe.alsoEn}” is its usual meaning elsewhere.</Text>
        )}
        <View style={{ marginVertical: 6 }}>
          <StageLine p={progress[e.id]} t={t(e)} after />
        </View>
        {isCheck ? (
          (last.parts ?? []).map((v, k) => {
            const x = partEntry(e, k);
            const answered = last.answer.split(' · ')[k]?.replace(/^[A-C]: /, '') ?? '';
            return (
              <Card key={k}>
                <View style={[s.row, { alignItems: 'flex-start', gap: 8 }]}>
                  <Text style={{ fontWeight: '700', flexShrink: 1, color: v === 'exact' ? C.good : v === 'close' ? C.mid : C.bad }}>Sentence {LETTERS[k]} · {v === 'exact' ? '✓' : v === 'close' ? '≈' : '✗'} {x.meaningEn}</Text>
                  {!!x.mainNote && <InfoDot open={checkNote === k} onPress={() => setCheckNote(checkNote === k ? null : k)} />}
                </View>
                {!last.idk && <Text style={s.muted}>Your answer: “{answered}”</Text>}
                {!!x.mainNote && checkNote === k && <Text style={s.infoText}>{x.mainNote}</Text>}
                <AltSentence a={{ ref: x.ref, he: x.sentenceHe, hlStart: x.hlStart, hlEnd: x.hlEnd, enHtml: x.sentenceEnHtml }} translations />
              </Card>
            );
          })
        ) : (
          <WordCard key={`${e.id}-${last.part}`} e={pe} frDefault={!!profile.showFr} />
        )}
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
        {editModal}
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
        const part = a.ask && !('check' in a.ask) ? a.ask.part : 0;
        const pe = partEntry(e, part);
        const color = a.verdict === 'exact' ? C.good : a.verdict === 'close' ? C.mid : C.bad;
        return (
          <Card key={a.id}>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={{ fontSize: 22 }}>{e.he}</Text>
              <Text style={{ color, fontWeight: '700' }}>{fmt(a.score)}</Text>
            </View>
            <View style={{ alignItems: 'flex-start' }}><WordTags id={e.id} lang={e.lang} /></View>
            <Text style={s.body}>{a.ask && 'check' in a.ask ? `Mastery check: ${[e.meaningEn, ...altTexts(e)].join(' · ')}` : pe.meaningEn}</Text>
            {!!profile.showFr && !!pe.meaningFr && <Text style={[s.muted, { fontStyle: 'italic' }]}>{pe.meaningFr}</Text>}
            <Text style={s.muted}>{a.idk ? 'You did not know it yet' : `Your answer: ${a.answer}`}</Text>
            <StageLine p={progress[e.id]} t={t(e)} after small />
          </Card>
        );
      })}
      <Button title="Home" onPress={onExit} />
    </ScrollView>
  );
}

const fmt = (n: number) => (Math.round(n * 100) / 100).toString();
