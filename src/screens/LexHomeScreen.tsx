import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { C, Loading, s } from '../components/ui';
import {
  LEXICON, LEVEL_NAMES, LexDecisions, LexFilters, LexInfo, LexSession, LexSources, SERIES,
  coreOnDaf, getLexSession, isDecided, lexId, lexInfo, lexSources, loadDecisions, saveLexSession, sourceState,
} from '../lib/lexicon';
import { Reviews, editorToken, loadReviews, stillValid } from '../lib/corrections';
import { DafTerm, dafCatalog, pageOrder, validatedIndex, viaOf } from '../lib/edit';
import { answered, isConfirmed } from '../lib/general';
import { reloadReview, useAnswers } from '../lib/useAnswers';
import { useCards } from '../lib/cards';
import { PREVIEW, STUDENTS } from '../lib/settings';
import CardsToReview from './CardsToReview';
import { SaveLine } from '../components/SaveLine';
import CopyAnswers from '../components/CopyAnswers';
import { normWord } from '../lib/hebrew';
import type { WordEntry } from '../lib/words';

const STATUS: [string, string][] = [
  ['todo', 'To review'], ['differ', 'Sources differ'], ['agree', 'All agree'], ['doubt', '⚑ Doubts'], ['done', 'Reviewed'], ['note', 'Has a note'],
];
let peeked = false;
let lastQuery = ''; // the search is kept when coming back from a word
const DEFAULT: LexFilters = { levels: [1], series: null, status: ['todo'], order: 'differ', type: 'core', tractate: null, daf: null };

/** One line of the lists: a Core word or a daf term, with what the editor did. */
type Item = {
  id: string; kind: 'core' | 'daf'; he: string; en: string; ref: string; n?: number; level?: number; series?: number; page?: string;
  reviewed: boolean; changed: boolean; doubt: boolean; note: boolean; src: 'differ' | 'agree' | 'none'; warn: boolean; via?: string | null;
};

const appWarn = (e: WordEntry) => (e.warn ?? []).some((w) => w !== 'ctx' && w !== 'phrase');

/** Verify home: search any word, progress that follows the filters, a review list built from filters, and Continue. */
export default function LexHomeScreen({ onReview, onOpen, onGeneral, onWords, onCard, onStudent, onSettings }: { onStudent?: () => void; onSettings?: () => void; onReview: () => void; onOpen: (id: string) => void; onGeneral: () => void; onWords: () => void; onCard: () => void }) {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [decisions, setDecisions] = useState<LexDecisions | null>(null);
  const [reviews, setReviews] = useState<Reviews>({});
  const [sources, setSources] = useState<Record<string, LexSources>>({});
  const [info, setInfo] = useState<Record<string, LexInfo>>({});
  const [sess, setSess] = useState<LexSession | null>(null);
  const [tab, setTab] = useState<'level' | 'series'>('level');
  const [f, setF] = useState<LexFilters>(DEFAULT);
  const [open, setOpen] = useState<'series' | 'tractate' | 'daf' | null>(null);
  const [q, setQ] = useState(lastQuery);
  const [catalog, setCatalog] = useState<DafTerm[] | null>(null);
  const [wantCatalog, setWantCatalog] = useState(false);
  const [stats, setStats] = useState(false); // "Statistics and other lists": the page as it was before the general questions
  const review = useAnswers();
  const cards = useCards();
  const [peek, setPeek] = useState(peeked); // the owner's test copy: the cards without answering the questions first
  peeked = peek;

  useEffect(() => {
    editorToken().then(setToken);
    loadDecisions(true).then(setDecisions);
    loadReviews().then(setReviews);
    lexSources().then(setSources);
    lexInfo().then(setInfo);
    getLexSession().then((x) => {
      setSess(x);
      if (x?.filters) setF({ ...DEFAULT, ...x.filters });
    });
  }, []);

  // the daf terms are loaded when they are needed (type, a tractate, or a search)
  const type = f.type ?? 'core';
  useEffect(() => {
    if (catalog || !(wantCatalog || type !== 'core' || f.tractate || q.trim())) return;
    dafCatalog().then(setCatalog);
  }, [type, f.tractate, q, wantCatalog, catalog]);

  // Core words of the chosen tractate or daf (index made from the saved Bavli)
  const [onDaf, setOnDaf] = useState<Record<string, number[]> | null>(null);
  useEffect(() => {
    if ((f.tractate || f.daf) && !onDaf) coreOnDaf().then(setOnDaf).catch(() => setOnDaf({}));
  }, [f.tractate, f.daf, onDaf]);
  const coreHere = useMemo(() => {
    if (!onDaf || !f.tractate) return null;
    const pages = f.daf ? [f.daf] : Object.keys(onDaf).filter((p) => p.startsWith(`${f.tractate} `));
    return new Set(pages.flatMap((p) => onDaf[p] ?? []));
  }, [onDaf, f.tractate, f.daf]);

  const validated = useMemo(() => (decisions ? validatedIndex(decisions, reviews) : new Map()), [decisions, reviews]);

  const coreItems: Item[] = useMemo(() => {
    if (!decisions) return [];
    return LEXICON.map((w) => {
      const d = decisions[w.n];
      const reviewed = isDecided(w, d);
      return {
        id: lexId(w.n), kind: 'core' as const, he: w.he, en: reviewed && d!.status === 'changed' && d!.meaning ? d!.meaning : w.en, ref: info[w.n]?.contexts[0]?.ref ?? '',
        n: w.n, level: w.level, series: w.series,
        reviewed, changed: reviewed && d!.status === 'changed', doubt: !!d?.doubt || d?.status === 'later',
        note: !!(d?.note || d?.mainNote || d?.extras?.some((x) => x.note)), src: sourceState(sources[w.n]),
        warn: info[w.n]?.vowels === 'differs' || !!sources[w.n]?.warnings?.length,
      };
    });
  }, [decisions, sources, info]);

  const dafItems: Item[] = useMemo(() => {
    if (!catalog) return [];
    return catalog.map(({ key, e, page }) => {
      const r = reviews[key];
      const reviewed = stillValid(e, r);
      const via = reviewed ? null : viaOf(e, validated);
      return {
        id: `dt:${key}`, kind: 'daf' as const, he: e.he, en: reviewed && r!.meaning && r!.verdict !== 'right' ? r!.meaning : e.meaningEn, ref: e.ref, page,
        reviewed, changed: reviewed && r!.verdict !== 'right' && !!r!.meaning && r!.meaning !== e.meaningEn,
        doubt: !!r?.doubt, note: !!(r?.note || r?.mainNote), src: 'none' as const, warn: appWarn(e), via,
      };
    });
  }, [catalog, reviews, validated]);

  // the words of the current scope (Type, Tractate, Daf, and level / series for Core)
  const scope = useMemo(() => {
    const core = type === 'daf' ? [] : coreItems.filter((it) => {
      if (f.tractate) return !!coreHere && coreHere.has(it.n!); // the Core words found in that tractate / on that daf
      return f.series ? it.series === f.series : f.levels.includes(it.level!);
    });
    const daf = type === 'core' ? [] : dafItems.filter((it) => (!f.tractate || it.page!.startsWith(`${f.tractate} `)) && (!f.daf || it.page === f.daf));
    return [...core, ...daf];
  }, [coreItems, dafItems, type, f, coreHere]);

  const list = useMemo(() => {
    const isDone = (it: Item) => it.reviewed || !!it.via;
    const words = scope.filter((it) => f.status.some((k) =>
      k === 'todo' ? !isDone(it)
        : k === 'differ' ? !isDone(it) && it.src === 'differ'
        : k === 'agree' ? !isDone(it) && it.src === 'agree'
        : k === 'doubt' ? it.doubt || (it.warn && !isDone(it))
        : k === 'done' ? isDone(it)
        : k === 'note' ? it.note : false));
    const rank = (it: Item) => ({ differ: 0, none: 1, agree: 2 })[it.src];
    const num = (it: Item) => (it.kind === 'core' ? it.n! : 10000);
    const sorted = [...words].sort((a, b) =>
      (f.order === 'differ' ? rank(a) - rank(b) : 0) || num(a) - num(b) || pageOrder(a.page ?? '', b.page ?? '') || refN(a.ref) - refN(b.ref));
    return sorted.map((it) => it.id);
  }, [scope, f]);

  const results = useMemo(() => {
    const t = q.trim();
    if (!t) return [];
    const heQ = normWord(t);
    const enQ = t.toLowerCase();
    const num = /^\d+$/.test(t) ? Number(t) : null;
    const all = [...coreItems, ...dafItems];
    return all.filter((it) => (num != null ? it.n === num : (heQ && normWord(it.he).includes(heQ)) || it.en.toLowerCase().includes(enQ))).slice(0, 40);
  }, [q, coreItems, dafItems]);

  if (token === undefined || !decisions) return <Loading message="Loading…" />;
  if (!token) {
    return (
      <View style={s.center}>
        <Text style={[s.body, { textAlign: 'center' }]}>{STUDENTS ? 'Editor mode is off on this device. Enter your GitHub token in Settings → Editor mode.' : 'The words are being reviewed. The students’ pages will come back later.\n\nReviewers: enter your key to continue.'}</Text>
        {!!onSettings && <Pressable onPress={onSettings} accessibilityRole="button" style={{ marginTop: 14, minHeight: 48, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 12, backgroundColor: C.accent }}><Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>Enter the reviewer’s key</Text></Pressable>}
      </View>
    );
  }

  const qs = review.data?.parts.flatMap((p) => p.questions) ?? [];
  const qN = qs.filter((x) => answered(x, review.answers.general[x.id])).length;
  const qDone = !!review.data && isConfirmed(review.data, review.answers);
  const ws = review.words ?? [];
  // the cards come when the general questions are confirmed and the first cards are ready
  const showCards = (qDone || peek) && !!cards.list?.some((c) => c.processed);
  const wN = ws.filter((w) => review.answers.words[w.id]?.choice).length;

  // ---------- progress of the scope ----------
  const own = scope.filter((it) => it.reviewed);
  const via = scope.filter((it) => !it.reviewed && it.via);
  const doubts = scope.filter((it) => it.doubt);
  const reviewedDoubts = own.filter((it) => it.doubt).length;
  const todo = scope.length - own.length - via.length;
  const changed = own.filter((it) => it.changed).length;
  const acc = (items: Item[]) => {
    const r = items.filter((it) => it.reviewed);
    if (!r.length) return null;
    const ch = r.filter((it) => it.changed).length;
    return { same: Math.round((100 * (r.length - ch)) / r.length), changed: Math.round((100 * ch) / r.length), n: r.length };
  };
  const accCore = acc(scope.filter((it) => it.kind === 'core'));
  const accDaf = acc(scope.filter((it) => it.kind === 'daf'));
  const differ = scope.filter((it) => !it.reviewed && !it.via && it.src === 'differ').length;
  const agree = scope.filter((it) => !it.reviewed && !it.via && it.src === 'agree').length;
  const scopeLabel = [
    type === 'core' ? '★ Core' : type === 'daf' ? 'Daf terms' : 'All words',
    f.daf ?? f.tractate ?? (type !== 'daf' ? (f.series ? `Série ${String(f.series).padStart(2, '0')}` : f.levels.map((l) => `Niveau ${l}`).join(', ')) : 'every daf'),
  ].join(' · ');
  const loadingScope = (type !== 'core' && !catalog) || (!!f.tractate && type !== 'daf' && !coreHere);

  const rows = tab === 'level'
    ? [1, 2, 3, 4].map((l) => ({ key: `l${l}`, name: `Niveau ${l}`, sub: LEVEL_NAMES[l], ws: coreItems.filter((it) => it.level === l) }))
    : SERIES.map((x) => ({ key: `s${x.series}`, name: `Série ${String(x.series).padStart(2, '0')}`, sub: x.theme, ws: coreItems.filter((it) => it.series === x.series) }));

  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const start = async () => {
    const x: LexSession = { ids: list, idx: 0, filters: f, started: new Date().toISOString() };
    await saveLexSession(x);
    onReview();
  };
  const where = sess && sess.idx < sess.ids.length ? sess : null;
  const seriesName = (n: number) => { const x = SERIES.find((y) => y.series === n)!; return `Série ${String(n).padStart(2, '0')} · ${x.theme}`; };
  const filterText = (x: LexFilters) => [
    x.type === 'daf' ? 'Daf terms' : x.type === 'all' ? 'All words' : '★ Core',
    x.daf ?? x.tractate ?? (x.series ? seriesName(x.series) : x.levels.map((l) => `Niveau ${l}`).join(', ')),
    STATUS.filter(([k]) => x.status.includes(k)).map(([, l]) => l).join(', '),
  ].join(' · ');
  const pages = catalog ? [...new Set(catalog.map((c) => c.page))].sort(pageOrder) : [];
  const tractates = [...new Set(pages.map((p) => p.replace(/ \d+[ab]$/, '')))];
  const dafs = f.tractate ? pages.filter((p) => p.startsWith(`${f.tractate} `)) : [];
  const nowLabel = (it: Item) => (it.kind === 'core' ? `★ Core · Niveau ${it.level}` : `Daf · ${it.page}`);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24, gap: 12 }} keyboardShouldPersistTaps="handled">
        <View>
          <Text style={s.h1}>Verify · Core & daf terms</Text>
          <Text style={s.muted}>Check each word's meaning against the sources.</Text>
          <View style={[s.row, { gap: 8, marginTop: 8, flexWrap: 'wrap' }]}>
            {/* grey, not clickable, until both pages are redone for the new process (owner, 2026-12-29) */}
            <View accessibilityRole="button" aria-disabled style={{ minHeight: 34, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 999, backgroundColor: '#A3A3A3' }}>
              <Text style={{ color: '#fff', fontSize: 14, fontWeight: '700' }}>▶ Tutorial</Text>
            </View>
            <View accessibilityRole="button" aria-disabled style={{ minHeight: 34, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: '#B5B5B5' }}>
              <Text style={{ color: '#A3A3A3', fontSize: 14, fontWeight: '700' }}>How meanings are checked</Text>
            </View>
          </View>
        </View>

        {/* search: any word, Core or daf term. It opens the old review page, so it is off with the students' screens */}
        {STUDENTS && <View style={{ gap: 6 }}>
          <TextInput value={q} onChangeText={(v) => { lastQuery = v; setQ(v); }} placeholder="Search: Aramaic, English or N°" placeholderTextColor={C.muted}
            onFocus={() => setWantCatalog(true)} style={[s.input, { marginVertical: 0, backgroundColor: '#fff' }]} autoCorrect={false} />
          {!!q.trim() && (
            <View style={[s.card, { marginBottom: 0, padding: 0, overflow: 'hidden' }]}>
              {!catalog && <Text style={[s.muted, { padding: 12, fontSize: 13 }]}>Loading the daf terms too…</Text>}
              {results.map((it, i) => (
                <Pressable key={it.id} onPress={() => onOpen(it.id)} style={({ pressed }) => ({ paddingVertical: 10, paddingHorizontal: 12, borderTopWidth: i ? 1 : 0, borderTopColor: C.border, backgroundColor: pressed ? C.accentSoft : '#fff', gap: 2 })}>
                  <View style={[s.row, { justifyContent: 'space-between', gap: 8 }]}>
                    <Text style={{ fontSize: 20, color: C.ink, flexShrink: 1 }}>{it.he}</Text>
                    <StatusTag it={it} />
                  </View>
                  <Text style={[s.muted, { fontSize: 13 }]}>{it.kind === 'core' ? `N° ${it.n} · ` : ''}{it.en} · {nowLabel(it)}{it.kind === 'daf' ? ` · ${it.ref}` : ''}</Text>
                </Pressable>
              ))}
              {catalog && !results.length && <Text style={[s.muted, { padding: 12 }]}>No word found.</Text>}
            </View>
          )}
        </View>}

        {!!onStudent && <Pressable onPress={onStudent} accessibilityRole="button" style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#B26A00', borderRadius: 10, backgroundColor: '#FFF8EA' }}><Text style={{ fontSize: 14, fontWeight: '600', color: '#7A4A00' }}>For Alexandre: the student’s card</Text></Pressable>}
        {/* the three steps of the review: general questions, proposed words, then the cards */}
        <SaveLine state={review.state} error={review.error} />
        {PREVIEW && review.ready && <CopyAnswers answers={review.answers} />}
        {review.ready && !review.data ? (
          <View style={[s.card, { marginBottom: 0, gap: 8 }]}>
            <Text style={s.body}>{review.error}</Text>
            <Pressable onPress={() => reloadReview()} accessibilityRole="button" style={{ alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center' }}><Text style={s.link}>Try again</Text></Pressable>
          </View>
        ) : showCards ? (
          <>
            <CardsToReview onOpen={onCard} />
            <Step title="GENERAL QUESTIONS" onPress={onGeneral} done={qDone} sub={!review.data ? 'Loading…' : qDone ? '✓ All answered' : !qN ? `${qs.length} questions` : qN < qs.length ? `${qN} of ${qs.length} answered` : 'All answered. Tap to confirm.'} />
          </>
        ) : (
          <>
            <Step title="GENERAL QUESTIONS" onPress={onGeneral} done={qDone} sub={!review.data ? 'Loading…' : qDone ? '✓ All answered' : !qN ? `${qs.length} questions` : qN < qs.length ? `${qN} of ${qs.length} answered` : 'All answered. Tap to confirm.'} />
            <Step title="PROPOSED WORDS" onPress={onWords} done={!!ws.length && wN === ws.length} sub={!review.words ? 'Loading…' : wN === ws.length ? '✓ All answered' : wN ? `${wN} of ${ws.length} answered` : `${ws.length} words`} />
          </>
        )}
        {!showCards && (<>
        <View style={{ backgroundColor: C.sandPale, borderWidth: 1, borderColor: C.border, borderRadius: 14, padding: 14 }}>
          <Text style={{ fontSize: 18, fontWeight: '700', color: C.ink }}>CARDS TO REVIEW</Text>
          <Text style={{ fontSize: 13, color: C.muted }}>{qDone ? 'We are preparing the cards. They will be here when they are ready.' : 'We prepare the cards after your answers.'}</Text>
          {PREVIEW && !!cards.list?.length && <Pressable onPress={() => setPeek(true)} accessibilityRole="button" style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', marginTop: 8, paddingHorizontal: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#B26A00', borderRadius: 10, backgroundColor: '#FFF8EA' }}><Text style={{ fontSize: 14, fontWeight: '600', color: '#7A4A00' }}>For Alexandre: open the cards now</Text></Pressable>}
        </View>
        {STUDENTS && <Pressable onPress={() => setStats(!stats)} accessibilityRole="button" accessibilityState={{ expanded: stats }} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 48, borderWidth: 2, borderColor: C.sandLine, borderRadius: 14, backgroundColor: C.sandPale, paddingHorizontal: 10 }}>
          <Text style={{ fontSize: 14, fontWeight: '700', color: C.sandInk }}>Statistics and other lists</Text>
          <Text style={{ fontSize: 16, color: C.accent }}>{stats ? '▴' : '▾'}</Text>
        </Pressable>}

        </>)}

        {stats && !showCards && (<>
        {where && (
          <Pressable onPress={onReview} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderWidth: 2, borderColor: C.accent, borderRadius: 14, padding: 14 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 12, letterSpacing: 0.6, color: C.accent, fontWeight: '700' }}>CONTINUE WHERE YOU LEFT OFF</Text>
              <Text style={{ fontSize: 16, fontWeight: '700', color: C.ink }}>Word {where.idx + 1} of {where.ids.length}</Text>
              <Text style={[s.muted, { fontSize: 13 }]}>{filterText(where.filters)}</Text>
            </View>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 20, fontWeight: '700' }}>→</Text></View>
          </Pressable>
        )}

        {/* progress of the chosen scope */}
        <View style={[s.card, { marginBottom: 0, gap: 10 }]}>
          <View style={[s.row, { justifyContent: 'space-between', gap: 8 }]}>
            <Text style={[s.label, { marginTop: 0, marginBottom: 0 }]}>Progress</Text>
            <Text style={[s.muted, { fontSize: 12, flexShrink: 1, textAlign: 'right' }]}>{scopeLabel}</Text>
          </View>
          {loadingScope ? <Text style={s.muted}>Loading…</Text> : (
            <>
              <View style={[s.row, { alignItems: 'baseline', gap: 8 }]}>
                <Text style={{ fontSize: 30, fontWeight: '700', color: C.ink }}>{own.length + via.length}</Text>
                <Text style={[s.muted, { fontSize: 16 }]}>of {scope.length} reviewed · {scope.length ? Math.round((100 * (own.length + via.length)) / scope.length) : 0}%</Text>
              </View>
              <Bar total={scope.length} parts={[[own.length - changed, C.good], [changed, C.accent], [via.length, '#8FBF9F']]} h={12} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 6 }}>
                <Key color={C.good} label="Confirmed" n={own.length - changed} />
                <Key color={C.accent} label="Meaning changed" n={changed} />
                {type !== 'core' && <Key color="#8FBF9F" label="✓ via Core / another daf" n={via.length} />}
                <Key color="#ECE7DC" label="To review" n={todo} />
              </View>
              <Text style={[s.muted, { fontSize: 13 }]}>
                {`Reviewed ${own.length} · of which ${reviewedDoubts} with doubts · ⚑ ${doubts.length} doubt${doubts.length === 1 ? '' : 's'} in all`}
                {type !== 'daf' && (differ || agree) ? ` · to review: ${differ} where sources differ, ${agree} where all agree` : ''}
              </Text>
              {(accCore || accDaf) && (
                <Text style={{ fontSize: 13, color: C.inkSoft }}>
                  {[accCore && `★ Core: confirmed as proposed ${accCore.same}% · changed ${accCore.changed}%`, accDaf && `Daf terms: confirmed as proposed ${accDaf.same}% · changed ${accDaf.changed}%`].filter(Boolean).join('\n')}
                </Text>
              )}
            </>
          )}
        </View>

        {/* Core: by level / by series */}
        {type !== 'daf' && !f.tractate && (
          <View style={[s.card, { marginBottom: 0, paddingTop: 12, gap: 8 }]}>
            <Segmented value={tab} options={[['level', 'By level'], ['series', 'By series']]} onChange={(v) => setTab(v as 'level' | 'series')} />
            {rows.map((r) => {
              const done = r.ws.filter((it) => it.reviewed).length;
              const ch = r.ws.filter((it) => it.changed).length;
              const diff = r.ws.filter((it) => !it.reviewed && it.src === 'differ').length;
              return (
                <View key={r.key} style={{ gap: 4, paddingVertical: 4 }}>
                  <View style={[s.row, { justifyContent: 'space-between', gap: 8 }]}>
                    <Text style={{ fontSize: 14, color: C.ink, flexShrink: 1 }}><Text style={{ fontWeight: '700' }}>{r.name}</Text> <Text style={{ color: C.muted }}>{r.sub}</Text></Text>
                    <Text style={[s.muted, { fontSize: 14 }]}>{done} / {r.ws.length}</Text>
                  </View>
                  <Bar total={r.ws.length} parts={[[done - ch, C.good], [ch, C.accent]]} h={8} />
                  {diff > 0 && <Text style={{ fontSize: 12, color: C.warnInk }}>{diff} with sources differing</Text>}
                </View>
              );
            })}
          </View>
        )}

        {/* filters */}
        <View style={[s.card, { marginBottom: 0, gap: 12 }]}>
          <Text style={[s.label, { marginTop: 0, marginBottom: 0 }]}>Build a review list</Text>
          <Field title="Type">
            <Segmented value={type} options={[['all', 'All'], ['core', '★ Core'], ['daf', 'Daf terms']]} onChange={(v) => setF({ ...f, type: v as 'all' | 'core' | 'daf' })} />
          </Field>
          <View style={[s.row, { gap: 8, alignItems: 'flex-start' }]}>
            <View style={{ flex: 1 }}>
              <Field title="Tractate">
                <Select label={f.tractate ?? 'All tractates'} open={open === 'tractate'} onToggle={() => { setWantCatalog(true); setOpen(open === 'tractate' ? null : 'tractate'); }}
                  options={[[null, 'All tractates'], ...tractates.map((t) => [t, t] as [string, string])]} onPick={(v) => { setF({ ...f, tractate: v, daf: null }); setOpen(null); }} loading={!catalog} />
              </Field>
            </View>
            <View style={{ flex: 1 }}>
              <Field title="Daf">
                <Select label={f.daf ? f.daf.replace(/^.* /, '') : f.tractate ? 'All dafim' : '—'} open={open === 'daf'} onToggle={() => f.tractate && setOpen(open === 'daf' ? null : 'daf')}
                  options={[[null, 'All dafim'], ...dafs.map((d) => [d, d.replace(/^.* /, '')] as [string, string])]} onPick={(v) => { setF({ ...f, daf: v }); setOpen(null); }} />
              </Field>
            </View>
          </View>
          {type !== 'daf' && !f.tractate && (
            <>
              <Field title="Level (Core)">
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {[1, 2, 3, 4].map((l) => (
                    <Chip key={l} on={!f.series && f.levels.includes(l)} label={`Niveau ${l}`} onPress={() => setF({ ...f, series: null, levels: toggle(f.levels, l) })} />
                  ))}
                </View>
              </Field>
              <Field title="Series (Core)">
                <Select label={f.series ? seriesName(f.series) : 'All series of the chosen levels'} open={open === 'series'} onToggle={() => setOpen(open === 'series' ? null : 'series')}
                  options={[[null, 'All series of the chosen levels'], ...SERIES.map((x) => [x.series, seriesName(x.series)] as [number, string])]} onPick={(v) => { setF({ ...f, series: v }); setOpen(null); }} />
              </Field>
            </>
          )}
          <Field title="Status">
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {STATUS.filter(([k]) => type !== 'daf' || (k !== 'differ' && k !== 'agree')).map(([k, l]) => <Chip key={k} on={f.status.includes(k)} label={l} onPress={() => setF({ ...f, status: toggle(f.status, k) })} />)}
            </View>
          </Field>
          <Field title="Order">
            <Segmented value={f.order} options={[['num', 'By N° / daf'], ['differ', 'Sources differ first']]} onChange={(v) => setF({ ...f, order: v as 'num' | 'differ' })} />
          </Field>
        </View>
        </>)}
        {!!onSettings && !PREVIEW && <Pressable onPress={onSettings} accessibilityRole="button" style={{ alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}><Text style={s.link}>⚙ Reviewer’s key</Text></Pressable>}
      </ScrollView>

      {stats && !showCards && <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 18, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.bg }}>
        <Pressable onPress={start} disabled={!list.length || loadingScope}
          style={({ pressed }) => ({ minHeight: 56, borderRadius: 12, backgroundColor: C.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, opacity: !list.length || loadingScope || pressed ? 0.6 : 1 })}>
          <View>
            <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>{where ? 'Start a new review' : 'Start review'}</Text>
            <Text style={{ color: '#fff', fontSize: 12, opacity: 0.9 }}>{loadingScope ? 'Loading…' : `${list.length} card${list.length === 1 ? '' : 's'} · ${scopeLabel}`}</Text>
          </View>
          <Text style={{ color: '#fff', fontSize: 22, fontWeight: '700' }}>→</Text>
        </Pressable>
      </View>}
    </View>
  );
}

/** One of the big boxes of the first page. */
function Step({ title, sub, done, onPress }: { title: string; sub: string; done: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 14, padding: 14, borderWidth: done ? 1 : 2, borderColor: done ? '#BFD9C9' : C.accent, backgroundColor: done ? '#F0F8F3' : '#fff', opacity: pressed ? 0.7 : 1 })}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 18, fontWeight: '700', color: C.ink }}>{title}</Text>
        <Text style={{ fontSize: 13, color: C.muted }}>{sub}</Text>
      </View>
      <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? 'transparent' : C.accent }}><Text style={{ color: done ? C.accent : '#fff', fontSize: 20, fontWeight: '700' }}>{done ? '›' : '→'}</Text></View>
    </Pressable>
  );
}

const refN = (ref: string) => Number(ref.match(/:(\d+)$/)?.[1] ?? 0);

function StatusTag({ it }: { it: Item }) {
  const t = it.reviewed ? { text: '✓ Reviewed', bg: C.goodSoft, ink: C.goodInk } : it.via ? { text: `✓ via ${it.via}`, bg: C.goodPale, ink: C.goodInk } : { text: 'Not yet', bg: '#F1EDE4', ink: C.muted };
  return (
    <View style={[s.row, { gap: 4 }]}>
      {it.doubt && <Text style={{ fontSize: 12, color: C.warnInk, fontWeight: '700' }}>⚑</Text>}
      <Text style={{ fontSize: 12, fontWeight: '700', color: t.ink, backgroundColor: t.bg, borderRadius: 6, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 2 }}>{t.text}</Text>
    </View>
  );
}

function Field({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 14, fontWeight: '600', color: C.ink }}>{title}</Text>
      {children}
    </View>
  );
}

function Select<T>({ label, open, onToggle, options, onPick, loading }: { label: string; open: boolean; onToggle: () => void; options: [T, string][]; onPick: (v: T) => void; loading?: boolean }) {
  return (
    <View style={{ gap: 4 }}>
      <Pressable onPress={onToggle} style={[s.input, { marginVertical: 0, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
        <Text style={{ fontSize: 15, color: C.ink, flexShrink: 1 }} numberOfLines={1}>{label}</Text>
        <Text style={{ color: C.accent }}>{open ? '▴' : '▾'}</Text>
      </Pressable>
      {open && (
        <ScrollView style={{ maxHeight: 260, borderWidth: 1, borderColor: C.border, borderRadius: 10, backgroundColor: '#fff' }} nestedScrollEnabled>
          {loading && <Text style={[s.muted, { padding: 10 }]}>Loading…</Text>}
          {options.map(([v, l], i) => (
            <Pressable key={String(v)} onPress={() => onPick(v)} style={{ paddingVertical: 10, paddingHorizontal: 12, borderTopWidth: i ? 1 : 0, borderTopColor: C.border }}>
              <Text style={{ fontSize: 15, color: C.ink }}>{l}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function Bar({ total, parts, h }: { total: number; parts: [number, string][]; h: number }) {
  const w = (x: number) => `${total ? (100 * x) / total : 0}%` as `${number}%`;
  return (
    <View style={{ flexDirection: 'row', height: h, borderRadius: 99, overflow: 'hidden', backgroundColor: '#ECE7DC' }}>
      {parts.map(([n, c], i) => <View key={i} style={{ width: w(Math.max(0, n)), backgroundColor: c }} />)}
    </View>
  );
}

function Key({ color, label, n }: { color: string; label: string; n: number }) {
  return (
    <View style={{ width: '50%', flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 12 }}>
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color, borderWidth: color === '#ECE7DC' ? 1 : 0, borderColor: '#D6CFBF' }} />
      <Text style={{ fontSize: 14, color: C.ink, flex: 1 }}>{label}</Text>
      <Text style={{ fontSize: 14, fontWeight: '700', color: C.ink }}>{n}</Text>
    </View>
  );
}

function Chip({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityState={{ selected: on }} style={[s.chip, { minHeight: 36, justifyContent: 'center' }, on && { backgroundColor: C.accent }]}>
      <Text style={{ color: on ? '#fff' : C.accent, fontWeight: '600', fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

function Segmented({ value, options, onChange }: { value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <View style={{ flexDirection: 'row', backgroundColor: '#F1EDE4', borderRadius: 10, padding: 3 }}>
      {options.map(([k, l]) => (
        <Pressable key={k} onPress={() => onChange(k)} style={{ flex: 1, minHeight: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: value === k ? '#fff' : 'transparent' }}>
          <Text style={{ fontSize: 14, fontWeight: '600', color: C.ink }}>{l}</Text>
        </Pressable>
      ))}
    </View>
  );
}
