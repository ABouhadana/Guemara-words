// The review card (24 changes approved by the owner, 28-29 Dec 2026): the live card, with a yellow box wherever the Rav must decide.
// All it shows comes from the private repository; all he does is kept at once (lib/cards.ts), and only Confirm finishes the card.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { C, FrToggle, LangPill, Loading, cap, s } from '../components/ui';
import { Blocks, Pieces } from '../components/Blocks';
import { MoreSheet } from '../components/MoreSheet';
import { Act, BoxHead, QuestionBox, RED, RadioRow, Sentence, q } from '../components/QuestionBox';
import type { Lang } from '../data/word-tags';
import { LEVEL_NAMES, LEX_BY_N, LexEvidence, lexEvidence } from '../lib/lexicon';
import { Box, Edit, Link, RCard, RSentence, Shown, SourceWords, alreadyOn, answerOf, isLive, loadCard, loadPlaces, refOf, viewCard } from '../lib/reviewCard';
import { CardAnswer, CardRow, setCard } from '../lib/cards';
import { useAnswers } from '../lib/useAnswers';
import { PREVIEW } from '../lib/settings';
import SayWord from '../components/SayWord';
import { AddMeaningSheet, NoteField } from './EditCard';
import { Sheet, SheetHead, SrcBadge, label } from './LexPanels';
import { LegendReview, ReviewPlaces, SourceSheet } from './ReviewPlaces';

const plural = (n: number, w: string) => `${n.toLocaleString('en')} ${w}${n === 1 ? '' : 's'}`;
const SCRIPT: [Lang, string][] = [['both', 'Hebrew and Aramaic'], ['ar', 'Aramaic'], ['he', 'Hebrew']];

type Props = {
  row: CardRow; answer?: CardAnswer; readOnly?: boolean; top?: React.ReactNode; after?: React.ReactNode; notkept?: boolean; reviewed?: string;
  onConfirm: (final: unknown, edit: Edit) => void; onNext: () => void; onOpen: (n: string) => void; onGeneral: () => void;
};

type Piece = import('../lib/general').Piece;
const SOURCES = ['Steinsaltz', 'Soncino', 'ArtScroll', 'Goldschmidt', 'Jastrow', 'CAL', 'Frank'];
/** Who writes the word: a list, or one text "Steinsaltz, Soncino" (a sentence, such as "A suggestion of the AI ...", stays whole). */
const bySources = (by: string | string[]) => { const l = Array.isArray(by) ? by : by.split(', '); return l.every((x) => SOURCES.includes(x)) ? l : [Array.isArray(by) ? by.join(', ') : by]; };

export default function ReviewCard({ row, answer, readOnly, top, after, notkept, onConfirm, onNext, onOpen, onGeneral, reviewed }: Props) {
  const [card, setCard_] = useState<RCard | null | undefined>(undefined);
  const [err, setErr] = useState('');
  const load = () => { setErr(''); setCard_(undefined); loadCard(row.n).then(setCard_).catch((e) => setErr((e as Error).message)); };
  useEffect(load, [row.n]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err || card === null || card === undefined) {
    return (
      <View style={{ flex: 1 }}>
        <View style={{ padding: 16, gap: 12 }}>{top}
          {err ? <><Text style={{ fontSize: 15, lineHeight: 22, color: C.ink }}>This card could not be loaded. {err}</Text><Act title="Try again" onPress={load} /></>
            : card === null ? <View style={r.white}><Text style={{ fontSize: 15, lineHeight: 22, color: C.ink }}>This card is not ready yet. We are still working on it.</Text></View> : <Loading message="Loading the card…" />}
        </View>
      </View>
    );
  }
  return <Loaded key={row.n} {...{ c: card, row, answer, readOnly, top, after, notkept, onConfirm, onNext, onOpen, onGeneral, reviewed }} />;
}

/** The note students see next to a meaning (ⓘ). It keeps what is typed; saved when the field is left. */
function MeaningNote({ value, onSave }: { value: string; onSave: (t: string) => void }) {
  const [t, setT] = useState(value);
  return <NoteField title="Note on this meaning" who="learners" value={t} max={120} onChange={setT} onSave={async (x) => onSave(x)} />;
}

function Loaded({ c, row, answer, readOnly, top, after, notkept, onConfirm, onNext, onOpen, onGeneral, reviewed }: Props & { c: RCard }) {
  const version = row.version;
  const saved: Edit = answer?.edit && answer.edit.version === version ? answer.edit : {};
  const e: Edit = saved.ownOn && !saved.own?.trim() ? { ...saved, ownOn: false, own: undefined } : saved; // his own words, erased: our suggestion is chosen again
  const now = useRef(e);
  now.current = e;
  const put = (x: Partial<Edit>) => { if (readOnly) return; const n = { ...now.current, ...x, version }; now.current = n; setCard(row.n, { edit: n }); };
  const [texts, setTexts] = useState<Record<string, RSentence>>();
  const [ev, setEv] = useState<LexEvidence>();
  const [open, setOpen] = useState<string | null>(null);
  const [fr, setFr] = useState(true);
  const [at, setAt] = useState(0);
  const [endMsg, setEndMsg] = useState(false);
  const [own, setOwn] = useState(e.own ?? '');
  const [off, setOff] = useState(false);
  const [info, setInfo] = useState(false);
  const [view, setView] = useState(false);
  const [editing, setEditing] = useState<{ i: number; t: string } | null>(null);
  const [tag, setTag] = useState<'' | 'lang' | 'rashi'>('');
  const [places, setPlaces] = useState<string | null>(null);
  const [passage, setPassage] = useState<{ id: string; i: number } | null>(null);
  const [source, setSource] = useState<{ src: SourceWords | ['dict', string, string]; p: string } | null>(null);
  const [allWords, setAllWords] = useState(false); // the long list of other words is closed at first
  const [legend, setLegend] = useState(false);
  const [adding, setAdding] = useState(false);
  const [frEdit, setFrEdit] = useState<{ id: string; t: string } | null>(null);
  const [links, setLinks] = useState(false);
  const [a, setA] = useState<'yes' | 'edit' | 'no' | null>(null); // the answer on the linked card
  const general = useAnswers();
  const spots = useRef<Record<string, unknown>>({});
  const spot = (k: string) => (x: unknown) => { spots.current[k] = x; };
  const jump = (k: string) => setTimeout(() => (spots.current[k] as { scrollIntoView?: (o: object) => void } | null)?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }), 60);
  // a sentence he added from the list of all the places has its text there
  const missing = Object.entries(e.places ?? {}).some(([k, z]) => z === 'show' && !c.sent[k.slice(k.indexOf('/') + 1)]);
  useEffect(() => { if (missing && !texts) loadPlaces(c.n).then((x) => x && setTexts(x.t)).catch(() => {}); }, [missing, texts, c.n]);
  useEffect(() => { let on = true; lexEvidence().then((x) => on && setEv(x[c.n])); return () => { on = false; }; }, [c.n]);

  const v = useMemo(() => viewCard(c, e, texts), [c, answer?.edit, version, texts]); // eslint-disable-line react-hooks/exhaustive-deps
  const w = LEX_BY_N.get(Number(c.n));
  const he = e.oldSpelling && w ? w.he : v.form ?? v.he ?? c.he;
  const m = v.main, seen = v.sentences(m), unsure = !seen.length && !!m.unsure, sen = unsure ? m.sen : seen, i = Math.min(at, Math.max(0, sen.length - 1)), p = sen[i];
  const first = m && c.meanings.find((x) => x.id === m.id)?.sen[0];
  const boxes = (k: string) => c.boxes.filter((b) => b.at === k && isLive(c, v, b));
  const asking = !readOnly && v.left.length > 0;
  const setPlace = (id: string, x: string, z: string) => put({ places: { ...now.current.places, [`${id}/${x}`]: z as 'show' }, sen: now.current.sen?.[x] ? { ...now.current.sen, [x]: z === 'show' ? 'yes' : 'no' } : now.current.sen });

  const reply = (b: Box, a: { a: string; own?: string } | null) => {
    const ids = new Set(b.options.flatMap((o) => [...(o.do?.keep ?? []), ...(o.do?.off ?? [])]));
    const x = now.current, box = { ...x.box };
    if (a) box[b.id] = a; else delete box[b.id];
    const kept = Object.fromEntries(Object.entries(x.kept ?? {}).filter(([k]) => !ids.has(k)));
    const main = b.options.some((o) => o.do?.main), en = b.options.some((o) => o.do?.en?.[m.id] || (o.own?.what === 'en' && o.own.id === m.id)); // only a question about the words of the MAIN meaning replaces his own words (card 73, 2026-12-31)
    put({ box, kept, ...(main ? { main: undefined } : {}), ...(en ? { ownOn: false, word: undefined, fits: {} } : {}) });
    if (a) { setOpen(null); jump(`box-${b.id}`); }
    setAt(0);
  };
  const keep = (x: Shown) => {
    if (readOnly) return;
    const b = c.boxes.find((y) => y.options.some((o) => o.do?.keep?.includes(x.id)) && y.options.some((o) => o.do?.off?.includes(x.id)));
    if (v.asked.has(x.id)) { const y = c.boxes.find((z) => z.at === x.id && v.left.includes(z.id)); if (y) { setOpen(y.id); jump(`box-${y.id}`); } return; }
    const want = x.state !== 'kept';
    const o = b && !b.options.some((z) => z.do?.main) && b.options.find((z) => (want ? z.do?.keep : z.do?.off)?.includes(x.id));
    if (b && o) return reply(b, { a: o.id });
    if (x.own && !want) return put({ added: now.current.added?.filter((y) => y.m.id !== x.id) });
    put({ kept: { ...now.current.kept, [x.id]: want } });
  };
  const goNext = () => { const k = v.left[0]; if (k === 'own') { setOpen('own'); jump('own'); } else { setOpen(k); jump(`box-${k}`); } };
  const final = () => ({ he, lang: v.lang, rashi: v.rashi || undefined, away: v.away || undefined, form: v.form, meanings: [v.main, ...v.others].filter(Boolean).map((x) => ({ id: x.id, main: x.id === m.id || undefined, en: x.en, fr: x.fr || undefined, note: x.note || undefined, sentences: v.sentences(x) })) });
  const toAsk: Link[] = v.mainChanged ? (c.links ?? []).filter((l) => !e.links?.[l.n]) : [];
  const confirm = () => {
    if (notkept) return onNext();
    if (v.left.length) return goNext();
    if (v.empty) return;
    if (!v.away && !v.form && toAsk.length) return setLinks(true);
    onConfirm(final(), now.current);
  };

  const box = (b: Box) => (
    <View key={b.id} ref={spot(`box-${b.id}`)}>
      <QuestionBox b={b} open={open === b.id} done={v.answered(b)} onOpen={() => setOpen(open === b.id ? null : b.id)} answer={answerOf(b, e)} suggested={!e.box?.[b.id] && !!b.suggest} onAnswer={(a) => reply(b, a === null && !e.box?.[b.id] && b.suggest ? { a: b.suggest } : a)}
        sen={(x) => { const z = Object.entries(e.places ?? {}).find(([k]) => k === `${b.of}/${x}`)?.[1]; return z ? (z === 'show' ? 'yes' : 'no') : e.sen?.[x]; }}
        onSen={(x, y) => { const sn = { ...now.current.sen, [x]: y }, pl = { ...now.current.places }; delete pl[`${b.of}/${x}`]; put({ sen: sn, places: pl }); if (b.sentences!.every((z) => sn[z])) { setOpen(null); jump(`box-${b.id}`); } }}
        text={v.text} onCard={onOpen} general={b.general ? general.answers.general[b.general.id]?.choice : undefined} onGeneral={onGeneral}
        single={b.rows ? b.rows.filter((x) => e.kept?.[x] !== false).length === 1 : false} gone={!!b.rows && b.rows.every((x) => e.kept?.[x] === false)}>
        {b.rows?.map((id) => { const x = c.meanings.find((y) => y.id === id)!; return <MeaningRow key={id} m={x} n={c.places[id] ?? x.count} text={v.text(x.sen[0])} p={x.sen[0]} on={e.kept?.[id] !== false} onKeep={() => put({ kept: { ...now.current.kept, [id]: e.kept?.[id] === false } })} fr={fr} onPlaces={() => setPlaces(id)} />; })}
      </QuestionBox>
    </View>
  );
  const badges = (x: Shown, pl?: string) => {
    const t = pl ? v.text(pl) : undefined;
    const names = [...(t?.src ?? []).map((y) => <SrcBadge key={y[0]} name={y[0]} tone={y[1]} onPress={() => setSource({ src: y, p: pl! })} />), ...(x.dict ?? []).map((y) => <SrcBadge key={y[0]} name={y[0]} tone="agree" onPress={() => setSource({ src: ['dict', y[0], y[1]], p: pl! })} />)];
    if (x.id === 'm1' && ev?.frank?.length) names.push(<SrcBadge key="Frank" name="Frank" tone="agree" onPress={() => setSource({ src: ['dict', 'Frank', ''], p: pl! })} />);
    return names.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>{names}</View> : null;
  };
  const french = (x: Shown, size = 15) => {
    if (!fr) return null;
    const b = c.boxes.find((y) => y.fr && y.at === x.id);
    if (b && v.left.includes(b.id)) return <Text style={{ fontSize: size, color: RED, fontWeight: '600' }}>French: please choose</Text>;
    if (x.open) return <Text style={{ fontSize: size - 1, color: C.muted }}>French: after your choice</Text>;
    return <Text style={{ fontSize: size, color: C.accent, fontStyle: 'italic' }}>{x.fr ? cap(x.fr) : c.meanings.some((y) => y.id === x.id && y.en.trim().toLowerCase() !== x.en.trim().toLowerCase()) ? 'The French for this wording will be added later.' : 'French: we make it from your words'}</Text>;
  };

  /** The French of any meaning can be typed or corrected (owner, 2026-12-31). */
  const frenchEdit = (x: Shown) => {
    const fb = c.boxes.find((y) => y.fr && y.at === x.id);
    if (!fr || readOnly || x.open || (fb && v.left.includes(fb.id))) return null;
    if (frEdit?.id !== x.id) return <Act title={x.fr ? '✎ Correct the French' : '✎ Type the French'} label={`French of ${x.en}`} onPress={() => setFrEdit({ id: x.id, t: x.fr ?? '' })} />;
    const save = () => { const f = { ...now.current.frs }; if (frEdit.t.trim()) f[x.id] = frEdit.t.trim(); else delete f[x.id]; put({ frs: f }); setFrEdit(null); };
    return (
      <View style={{ gap: 6 }}>
        <TextInput value={frEdit.t} onChangeText={(t) => setFrEdit({ id: x.id, t })} autoFocus accessibilityLabel={`French of ${x.en}`} placeholder="Meaning in French" placeholderTextColor={C.muted} style={q.input} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}><Act title="Save" onPress={save} /><Act title="Cancel" style={{ borderColor: 'transparent' }} onPress={() => setFrEdit(null)} /></View>
      </View>
    );
  };

  const lvl = w ? `★ Core · Niveau ${w.level} · ${LEVEL_NAMES[w.level]} · N° ${w.n}` : 'New card';
  const orig = c.meanings.find((x) => x.role === 'main')!;
  const switched = !!e.main && e.main !== orig.id;
  const cur = m && c.meanings.find((x) => x.id === m.id);

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 6, paddingBottom: 24, gap: 12 }} keyboardShouldPersistTaps="handled">
        {top}
        {!!c.result && <View style={r.green}><Text style={{ fontSize: 17, lineHeight: 23, fontWeight: '700', color: C.goodInk }}>✓ Result of your change</Text><Blocks blocks={c.result} onCard={(n) => onOpen(String(n))} /><Text style={r.t}>If this is right, press Confirm.</Text></View>}

        {/* the word and its first sentence */}
        <View style={[s.card, { marginBottom: 0 }]}>
          <View style={[s.row, { justifyContent: 'space-between', gap: 8 }]}><Text style={{ flexShrink: 1, fontSize: 12, fontWeight: '700', color: C.gold }}>{lvl}</Text><FrToggle on={fr} onChange={setFr} /></View>
          <View style={[s.row, { gap: 6, flexWrap: 'wrap', marginTop: 6 }]}>
            {!!v.lang && <Pressable disabled={readOnly} onPress={() => setTag(tag === 'lang' ? '' : 'lang')} accessibilityRole="button" accessibilityLabel="Change the language"><LangPill lang={v.lang} edit={!readOnly} /></Pressable>}
            {v.rashi && <Pressable disabled={readOnly} onPress={() => setTag(tag === 'rashi' ? '' : 'rashi')} accessibilityRole="button" accessibilityLabel="Rashi and Tosafot tag" style={r.pill}><Text style={{ fontSize: 13, fontWeight: '700', color: '#7A2E0E' }}>Rashi · Tosafot{readOnly ? '' : '  ✎'}</Text></Pressable>}
            {!!reviewed && <Text style={{ fontSize: 12, fontWeight: '700', color: C.muted, backgroundColor: '#F1EDE4', borderRadius: 6, overflow: 'hidden', paddingHorizontal: 7, paddingVertical: 2 }}>{reviewed}</Text>}
          </View>
          {tag === 'lang' && <View style={r.panel} accessibilityRole="radiogroup">{SCRIPT.map(([k, t]) => <RadioRow key={k} on={v.lang === k} text={t} onPress={() => { put({ lang: k }); setTag(''); }} />)}</View>}
          {tag === 'rashi' && <View style={r.panel}><Text style={r.t}>This word is used mostly in Rashi and Tosafot.</Text><Act title="Take this tag off" onPress={() => { put({ rashi: false }); setTag(''); }} /></View>}
          {c.rashi && !v.rashi && e.rashi === false && <Act title="Undo: put the tag “Rashi · Tosafot” back" onPress={() => put({ rashi: undefined })} style={{ marginTop: 6 }} />}
          <Text style={[s.word, { paddingHorizontal: 12 }, boxes('word').some((b) => !v.answered(b) && b.options.some((o) => o.do?.form || o.do?.away)) && { color: RED }]}>{he}</Text>
          {PREVIEW && <SayWord n={c.n} he={he} />}
          {!!c.also?.length && !v.form && <Text style={{ fontSize: 13, color: C.muted, textAlign: 'center' }}>also written: {c.also.join(', ')}</Text>}
          {!!c.spelling && (
            <View style={r.blue}>
              <Text style={{ fontSize: 15, lineHeight: 21, fontWeight: '700', color: C.accent }}>{c.spelling.rule ?? (e.oldSpelling ? 'The old spelling is back' : 'We changed the spelling of this word')}</Text>
              {([['Before', [c.spelling.before].flat() as Piece[], c.spelling.beforeN], ['Now', [c.spelling.now].flat() as Piece[], c.spelling.nowN]] as const).map(([t, x, n]) => (
                <View key={t} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={r.t}><Text style={{ fontWeight: '700' }}>{t}</Text>{c.spelling!.rule ? '' : ` · ${typeof n === 'string' ? n : plural(n, 'time')} in the Gemara`}</Text><Pieces t={x} rtl style={{ fontSize: 22, lineHeight: 32 }} /></View>
              ))}
              <Text style={r.t}>{e.oldSpelling ? 'We prepare the card again with it. It then comes back to you.' : c.spelling.why}</Text>
              {!readOnly && !c.spelling.rule && <Act title={e.oldSpelling ? 'Undo' : 'Put the old spelling back'} onPress={() => put({ oldSpelling: !e.oldSpelling })} />}
            </View>
          )}
          {!readOnly && boxes('word').map((b) => <View key={b.id} style={{ marginVertical: 6 }}>{box(b)}</View>)}
          {v.away && <View style={r.panel}><Text style={{ fontSize: 15, fontWeight: '700', color: C.ink }}>This card will be taken away</Text><Text style={r.t}>Students will no longer see it. Nothing is deleted.</Text></View>}
          {!!v.form && <View style={r.panel}><Text style={{ fontSize: 15, fontWeight: '700', color: C.ink }}>The card changes to this form</Text><Text style={r.t}>We prepare the meanings and the sentences again for it. The card then comes back to you.</Text></View>}
          {!v.away && !v.form && !hold(c, v) && (
            <>
              <View style={[s.row, { justifyContent: 'space-between', marginTop: 12, marginBottom: 4 }]}>
                <Text style={label}>{p ? refOf(p) : ''}</Text>
                {!!p && <Act title="Next student example ›" onPress={() => { if (i >= sen.length - 1 && (sen.length < 2 || !endMsg)) return setEndMsg(true); setEndMsg(false); setAt(sen.length > 1 ? (i + 1) % sen.length : 0); }} />}
              </View>
              {p ? <Sentence p={p} x={v.text(p)} blue={v.blue(p)} line={v.line(p)} size={20} head="" /> : <Text style={{ fontSize: 14, fontWeight: '600', color: C.bad }}>Students see no sentence</Text>}
              {!!p && (
                <View accessibilityLiveRegion="polite" style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  {endMsg ? <Text style={{ flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '600', color: '#8A4B00' }}>No more validated student examples.{sen.length > 1 ? ' Tap again to go back to the first.' : ''}</Text>
                    : unsure ? <Text style={{ flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '600', color: C.bad }}>Not confirmed: students do not see this sentence</Text>
                    : i ? <Text style={{ fontSize: 13, color: C.muted }}>Sentence {i + 1} of {sen.length}</Text>
                    : <Text style={{ flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '600', color: C.goodInk }}>{e.first?.[m.id] === p && p !== first ? '✓ Your choice: students see this sentence first' : '✓ Students see this sentence first'}</Text>}
                  {!readOnly && !endMsg && !unsure && (i ? <Act title="Show this one first" onPress={() => { put({ first: { ...now.current.first, [m.id]: p } }); setAt(0); }} /> : e.first?.[m.id] === p && p !== first && <Act title="Undo" onPress={() => { const f = { ...now.current.first }; delete f[m.id]; put({ first: f }); }} />)}
                </View>
              )}
              <View style={{ borderTopWidth: 1, borderTopColor: C.border, paddingTop: 10, marginTop: 2, marginBottom: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ fontSize: 13, color: C.muted }}>🔒 Only reviewers see</Text>
                {v.count(m) > 0 ? <Act title={`See all ${plural(v.count(m), 'place')} ›`} onPress={() => setPlaces(m.id)} /> : unsure ? <Act title={`See the ${plural(cur?.found ?? 0, 'place')} found ›`} onPress={() => setPlaces(m.id)} /> : <Text style={{ fontSize: 13, color: C.muted }}>{c.example ? 'Places: not checked yet' : 'No confirmed place'}</Text>}
              </View>
              {!readOnly && boxes('sentence').map(box)}
            </>
          )}
        </View>

        {!v.away && !v.form && !hold(c, v) && (
          <>
            {/* the main meaning */}
            <View style={{ backgroundColor: C.accentSoft, borderRadius: 14, padding: 12, gap: 8 }}>
              <View style={[s.row, { justifyContent: 'space-between', gap: 8 }]}>
                <Text style={[label, { flex: 1, color: C.accent, fontWeight: '700' }]}>Main meaning · choose one</Text>
                <Pressable onPress={() => setLegend(true)} accessibilityRole="button" accessibilityLabel="What the badge colours mean" style={{ minHeight: 32, justifyContent: 'center', borderWidth: 1, borderColor: C.accent, backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 10 }}><Text style={{ color: C.accent, fontSize: 13, fontWeight: '700' }}>ⓘ Badges</Text></Pressable>
              </View>
              {(() => {
                const on = !e.ownOn && !e.word && !m.open, wait = v.asked.has(m.id);
                // he chose it: a tap on it, "Make this the main meaning", an answer that says which meaning or which words, or the card is confirmed
                const his = !!e.picked || !!e.main || !!reviewed || c.boxes.some((b) => { const o = b.options.find((z) => z.id === e.box?.[b.id]?.a); return !!o && (!!o.do?.main || !!o.do?.en?.[m.id] || (o.own?.what === 'en' && o.own.id === m.id)); });
                const base = e.ownOn || e.word ? viewCard(c, { ...e, ownOn: false, word: undefined }, texts).main : m;
                return (
                  <Choice on={on} tag={!on || readOnly ? '' : his ? 'Chosen' : 'Our suggestion'} disabled={readOnly} name={base.en} onPress={() => { if (m.open) { const y = c.boxes.find((z) => v.left.includes(z.id) && z.options.some((o) => o.do?.en?.[m.id])); if (y) { setOpen(y.id); jump(`box-${y.id}`); } return; } put({ ownOn: false, word: undefined, fits: {}, picked: true }); setAt(0); }}>
                    {badges(base, c.meanings.find((x) => x.id === base.id)?.sen[0] ?? base.sen[0])}
                    <Text style={{ fontSize: 17, lineHeight: 23, fontWeight: '700', color: wait ? RED : on ? C.ink : C.inkSoft }}>{base.en}{!readOnly && !!c.today && c.today.trim().toLowerCase() !== base.en.trim().toLowerCase() && <Text style={{ fontSize: 14, fontWeight: '400', color: C.muted }}>{`  (currently: ${c.today})`}</Text>}</Text>
                    <Text style={{ fontSize: 12, color: C.muted }}>{v.count(m) ? plural(v.count(m), 'confirmed place') : c.example ? 'Places: not checked yet' : `${plural(cur?.found ?? 0, 'place')} found, none confirmed`}</Text>
                    {french(base)}
                  </Choice>
                );
              })()}
              {frenchEdit(m)}
              {(cur?.words ?? []).filter((x) => x.en !== m.en).length > 2 && !e.word && !m.open && (
                <Pressable onPress={() => setAllWords(!allWords)} accessibilityRole="button" accessibilityState={{ expanded: allWords }} style={{ minHeight: 44, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingHorizontal: 4 }}>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: C.accent, flexShrink: 1 }}>Other words in the translations ({cur!.words!.filter((x) => x.en !== m.en).length})</Text><Text style={{ fontSize: 14, color: C.accent }}>{allWords ? '▴' : '▾'}</Text>
                </Pressable>
              )}
              {(m.open ? [] : cur?.words ?? []).filter((x) => x.en !== m.en || e.word === x.en).filter((x, _, l) => l.length <= 2 || allWords || e.word === x.en).map((x) => (
                <Choice key={x.en} on={!e.ownOn && e.word === x.en} tag={!e.ownOn && e.word === x.en && !readOnly ? 'Chosen' : ''} disabled={readOnly} name={x.en} onPress={() => { put({ ownOn: false, word: x.en, fits: {} }); setAt(0); }}>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>{bySources(x.by).map((y) => SOURCES.includes(y) ? <SrcBadge key={y} name={y} tone="alt" /> : <Text key={y} style={{ fontSize: 13, color: C.muted, flexShrink: 1 }}>{y}</Text>)}</View>
                  <Text style={{ fontSize: 17, lineHeight: 23, fontWeight: '700', color: C.inkSoft }}>{x.en}</Text>
                </Choice>
              ))}
              {!readOnly && [...new Set([orig.id, m.id])].flatMap(boxes).filter((b) => b.at === m.id || b.options.some((o) => o.do?.main)).map(box)}
              {!readOnly && (
                <View ref={spot('own')} style={{ backgroundColor: e.ownOn ? '#fff' : C.accentPale, borderColor: e.ownOn ? C.accent : C.accentLine, borderWidth: 2, borderRadius: 14, padding: 10, gap: 4, ...(e.ownOn ? tagged : {}) }}>
                  {e.ownOn && <EdgeTag text="Chosen" />}
                  <Text style={{ fontSize: 13, fontWeight: '600', color: C.ink }}>Not right? Type your own meaning</Text>
                  <TextInput value={own} onChangeText={(t) => { setOwn(t); put({ own: t, ownOn: !!t.trim(), word: undefined, fits: {} }); setAt(0); setOpen(t.trim() ? 'own' : null); }} onFocus={() => { if (own.trim() && !now.current.ownOn) put({ ownOn: true, word: undefined }); }}
                    accessibilityLabel="Your own meaning" placeholder="Meaning in English" placeholderTextColor={C.muted} style={[q.input, e.ownOn && { fontWeight: '700' }]} />
                </View>
              )}
              {!readOnly && !!e.ownOn && !!own.trim() && (() => {
                const x = alreadyOn(own, [...c.meanings, ...(e.added ?? []).map((y) => y.m)], m.id);
                return x && (
                  <View style={r.orange}>
                    <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: '700', color: C.ink }}>“{x.en}” is already a meaning on this card.</Text>
                    <Text style={r.t}>To teach it first, use this button. Its own sentences come with it.</Text>
                    {!x.own && <Act title={`↑ Make “${x.en}” the main meaning`} onPress={() => { setOwn(''); put({ main: x.id, own: '', ownOn: false, word: undefined, fits: {}, kept: { ...now.current.kept, [x.id]: true, [m.id]: true } }); setAt(0); setOpen(null); setEndMsg(false); }} />}
                  </View>
                );
              })()}
              {!readOnly && !!v.words?.groups.length && <OwnWords v={v} fits={e.fits ?? {}} open={open === 'own'} onOpen={() => { setOpen(open === 'own' ? null : 'own'); }} onFits={(f) => { put({ fits: f }); if (v.words!.groups.every(([k]) => f[k])) { setOpen(null); jump('own'); } setAt(0); }} hidden={(x) => v.state(x, m) !== 'show'} onHide={(x, h) => setPlace(m.id, x, h ? 'hide' : 'show')} />}
              {!readOnly && switched && (
                <View style={r.green}>
                  <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: '700', color: C.goodInk }}>✓ “{m.en}” is now the main meaning.</Text>
                  <Text style={r.t}>Students learn it first. “{v.others.find((x) => x.id === orig.id)?.en ?? orig.en}” stays on the card, under “Other meanings”.</Text>
                  {v.count(orig as Shown) > v.count(m) && <Text style={r.t}>“{orig.en}” is more common: {plural(v.count(orig as Shown), 'place')}, against {v.count(m)}. Your choice stays.</Text>}
                </View>
              )}
              {!readOnly && <MeaningNote key={`note-${m.id}`} value={m.note ?? ''} onSave={(t) => put({ notes: { ...now.current.notes, [m.id]: t } })} />}
              {!readOnly && !!e.ownOn && !!own.trim() && (
                <View style={[r.white, { gap: 4 }]}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: C.ink }}>Why was it wrong? <Text style={{ fontWeight: '400', color: C.muted }}>(private · helps improve the app)</Text></Text>
                  <TextInput value={e.whyWrong ?? ''} onChangeText={(t) => put({ whyWrong: t })} multiline accessibilityLabel="Why was it wrong?" placeholder="e.g. too literal, another sense here…" placeholderTextColor={C.muted} style={[q.input, { minHeight: 56, textAlignVertical: 'top' }]} />
                </View>
              )}
            </View>

            {/* the other meanings */}
            <View style={{ backgroundColor: C.sand, borderRadius: 14, padding: 12, gap: 8 }}>
              <View style={[s.row, { justifyContent: 'space-between' }]}>
                <Text style={[label, { color: C.sandInk, fontWeight: '700' }]}>Other meanings</Text>
                <Text style={{ fontSize: 12, color: C.muted }}>{v.others.filter((x) => !v.asked.has(x.id) || x.role !== 'off').length + c.boxes.filter((b) => v.left.includes(b.id)).flatMap((b) => b.rows ?? []).filter((x) => e.kept?.[x] !== false).length} kept</Text>
              </View>
              {!readOnly && boxes('others').map(box)}
              {v.others.map((x) => other(x))}
              {v.off.length > 0 && (
                <View style={{ borderWidth: 2, borderColor: C.sandLine, borderRadius: 14, backgroundColor: C.sandPale, paddingHorizontal: 10, gap: 8, paddingBottom: off ? 10 : 0 }}>
                  <Pressable onPress={() => setOff(!off)} accessibilityRole="button" accessibilityState={{ expanded: off }} style={{ minHeight: 44, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: C.sandInk }}>Other meanings not kept ({v.off.length})</Text><Text style={{ fontSize: 16, color: C.accent }}>{off ? '▴' : '▾'}</Text>
                  </Pressable>
                  {off && v.off.map((x) => other(x))}
                </View>
              )}
              {!readOnly && <Pressable onPress={() => setAdding(true)} accessibilityRole="button" style={{ alignSelf: 'flex-start', borderWidth: 1, borderStyle: 'dashed', borderColor: C.sandInk, borderRadius: 10, paddingHorizontal: 12, minHeight: 40, justifyContent: 'center' }}><Text style={{ color: C.sandInk, fontSize: 14, fontWeight: '700' }}>+ Add another meaning</Text></Pressable>}
            </View>
            {!!c.links?.length && <View style={[r.white, { gap: 6 }]}>{c.links.map((l) => <View key={l.n} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}><Text style={{ flex: 1, fontSize: 14, lineHeight: 20, color: C.ink }}>{e.links?.[l.n] === 'no' ? 'No longer linked' : e.links?.[l.n] ? 'Still linked' : 'Linked'} with {/^\d/.test(l.n) ? `card ${l.n}` : `the new card “${l.en}”`}</Text><Act title="Open ›" label={`Open ${l.en}`} onPress={() => onOpen(l.n)} /></View>)}</View>}
            {c.info.length > 0 && infoSection()}
          </>
        )}
        {after}
      </ScrollView>

      {!readOnly && (
        <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 14, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.bg }}>
          <Pressable onPress={confirm} disabled={!asking && v.empty && !notkept} accessibilityRole="button" style={({ pressed }) => [r.confirm, asking && !notkept && { backgroundColor: C.warnSoft, borderColor: '#D9A441' }, (pressed || (!asking && v.empty)) && { opacity: 0.5 }]}>
            <View style={{ flexShrink: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: asking && !notkept ? C.warnInk : '#fff' }}>{notkept ? 'Next card' : asking ? `${plural(v.left.length, 'question')} to answer` : v.away ? '✓ Confirm: take it away' : '✓ Confirm'}</Text>
              <Text style={{ fontSize: 12, color: asking && !notkept ? C.warnInk : '#fff' }}>{notkept ? 'You removed this card' : asking ? (v.left.length > 1 ? 'Tap to see the first one' : 'Tap to see it') : v.empty ? 'Choose the main meaning first' : answer?.done === 'confirmed' ? 'Already confirmed · next card' : `${v.others.length && !v.away && !v.form ? `+ ${plural(v.others.length, 'extra meaning')} · ` : ''}then the next card`}</Text>
            </View>
            <Text style={{ fontSize: 22, fontWeight: '700', color: asking && !notkept ? C.warnInk : '#fff' }}>{asking && !notkept ? '›' : '→'}</Text>
          </Pressable>
        </View>
      )}

      {places && (() => { const x = [v.main, ...v.others, ...v.off].find((y) => y.id === places) ?? ({ ...c.meanings.find((y) => y.id === places)!, state: 'kept' } as Shown); const l = x.state === 'off' ? [] : v.sentences(x); return <ReviewPlaces n={c.n} m={x} others={[v.main, ...v.others].filter((y) => y.id !== x.id && !y.own)} count={v.count(x) || (x.unsure ? x.found ?? 0 : 0)} state={(y) => v.state(y, x)} shows={(y) => l.includes(y)} onState={(y, z) => setPlace(x.id, y, z)} onClose={() => setPlaces(null)} readOnly={readOnly} />; })()}
      {passage && passageSheet()}
      {source && <SourceSheet src={source.src} p={source.p} x={v.text(source.p)} m={m} ev={ev} onClose={() => setSource(null)} />}
      {legend && <LegendReview onClose={() => setLegend(false)} />}
      {view && <MoreSheet word={he} reviewer lines={c.info.flatMap((x, k) => (e.info?.[k] === null ? [] : [{ ...x, en: e.info?.[k] ?? x.en }]))} onClose={() => setView(false)} />}
      {links && linksSheet()}
      {adding && <AddMeaningSheet free n={w?.n ?? null} term={he.replace(/[?!]/g, '')} mainText={m.en} onClose={() => setAdding(false)}
        onKeep={(x, note) => {
          const has = !!x.ref && !!x.he && x.hlStart != null && x.hlEnd != null; // with a sentence, or without one (owner, 2026-12-31)
          const t = (x.enHtml ?? '').replace(/<[^>]+>/g, '');
          const mm = `own${Date.now()}`;
          put({ added: [...(now.current.added ?? []), { m: { id: mm, en: x.text, fr: x.fr ?? '', count: 0, role: 'kept', sen: has ? [`${x.ref}|${x.hlStart}`] : [], own: true, ...(note ? { note } : {}) },
            s: has ? { he: [x.he!.slice(0, x.hlStart), x.he!.slice(x.hlStart, x.hlEnd), x.he!.slice(x.hlEnd)], en: [t, '', ''] } : { he: ['', '', ''], en: ['', '', ''] } }] });
          setAdding(false);
        }} />}
    </View>
  );

  // ---------- parts (plain functions, not components: a component made in here would start again at every change) ----------
  function other(x: Shown) {
    const on = x.state === 'kept' && !(v.asked.has(x.id) && x.role === 'off'), wait = v.asked.has(x.id), l = v.sentences(x), n = v.count(x);
    return (
      <View key={x.id} style={{ backgroundColor: on ? '#fff' : C.sandPale, borderColor: on ? C.sandInk : C.sandLine, borderWidth: 2, borderRadius: 14, padding: 10, gap: 8 }}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1, gap: 5 }}>
            {x.own ? <View style={{ flexDirection: 'row' }}><SrcBadge name="Your meaning" tone="alt" /></View> : badges(x, l[0] ?? x.sen[0])}
            <Text style={{ fontSize: 17, lineHeight: 23, fontWeight: '700', color: wait ? RED : on ? C.ink : C.inkSoft }}>{x.en}</Text>
            {(x.fr || x.own) ? french(x, 14) : null}
            {on && !wait && frenchEdit(x)}
            {!!x.expression && <Text style={{ fontSize: 13, lineHeight: 18, fontWeight: '600', color: C.sandInk }}>An expression with another word, not a meaning of the word alone</Text>}
            {x.own && !x.sen.length && <Text style={{ fontSize: 13, lineHeight: 18, color: C.muted }}>No sentence yet. We look for its places. Students see it once it has a sentence.</Text>}
            {!!x.why && !on && <Text style={{ fontSize: 13, lineHeight: 18, color: C.muted }}>{x.why}</Text>}
          </View>
          {!readOnly && <Pressable onPress={() => keep(x)} accessibilityRole="button" accessibilityLabel={`${on ? 'Kept' : 'Keep'}: ${x.en}`} accessibilityState={{ selected: on }} style={{ alignSelf: 'center', minHeight: 36, justifyContent: 'center', borderRadius: 8, paddingHorizontal: 10, backgroundColor: on ? C.sandInk : C.sand }}><Text style={{ fontSize: 12, fontWeight: '700', color: on ? '#fff' : C.sandInk }}>{on ? '✓ Kept' : '+ Keep'}</Text></Pressable>}
        </View>
        {!on && x.role === 'off' && !x.own && !x.expression && !/, sure\.$/.test(x.why ?? '') && (
          <View accessibilityRole="alert" style={{ borderColor: RED, borderWidth: 1, borderRadius: 8, padding: 8, backgroundColor: '#FFF4F3' }}>
            <Text style={{ fontSize: 14, lineHeight: 20, color: C.ink }}><Text style={{ fontWeight: '700', color: RED }}>There is a doubt. </Text>{(x.look?.length ?? 0) > 1 ? 'This meaning is not confirmed. The places below were found by the program, and the word marked in the English may be wrong.' : 'This meaning is not confirmed.'}</Text>
          </View>
        )}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {!!(l[0] ?? x.sen[0]) && !(!on && (x.look?.length ?? 0) > 1) && <Act title={`${refOf(l[0] ?? x.sen[0])} ›`} onPress={() => setPassage({ id: x.id, i: 0 })} />}
          {!!(c.places[x.id]) && <Act title={`${plural(n, 'place')} ›`} onPress={() => setPlaces(x.id)} />}
          {!readOnly && on && !wait && !x.own && <Act title="↑ Make this the main meaning" onPress={() => { put({ main: x.id, ownOn: false, word: undefined, fits: {}, kept: { ...now.current.kept, [m.id]: true } }); setAt(0); setEndMsg(false); }} />}
        </View>
        {!on && (x.look?.length ?? 0) > 1 && (
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 13, lineHeight: 18, fontWeight: '600', color: C.ink }}>{x.look!.length} of the {plural(Math.max(x.found ?? 0, x.look!.length), 'place')} found · students do not see them</Text>
            {x.look!.map((p) => <Sentence key={p} p={p} x={v.text(p)} />)}
          </View>
        )}
        {!readOnly && boxes(x.id).filter((b) => !(x.id === orig.id && b.options.some((o) => o.do?.main))).map(box)}
        {!readOnly && on && !wait && <MeaningNote value={x.note ?? ''} onSave={(t) => put({ notes: { ...now.current.notes, [x.id]: t } })} />}
      </View>
    );
  }

  function passageSheet() {
    const x = [v.main, ...v.others, ...v.off].find((y) => y.id === passage!.id);
    if (!x) return null;
    const l = v.sentences(x).length ? v.sentences(x) : x.sen, k = Math.min(passage!.i, l.length - 1), z = l[k];
    return (
      <Sheet onClose={() => setPassage(null)}>
        <SheetHead title={x.en} sub={l.length > 1 ? `Sentence ${k + 1} of ${l.length}` : refOf(z)} onClose={() => setPassage(null)} />
        <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 10 }}>
          <Sentence p={z} x={v.text(z)} size={20} />
          {x.state !== 'off' && !k && <Text style={{ fontSize: 13, fontWeight: '600', color: C.goodInk }}>✓ Students see this sentence first</Text>}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {l.length > 1 && <Act title="Next student example ›" onPress={() => setPassage({ id: x.id, i: (k + 1) % l.length })} />}
            {!readOnly && k > 0 && <Act title="Show this one first" onPress={() => { put({ first: { ...now.current.first, [x.id]: z } }); setPassage({ id: x.id, i: 0 }); }} />}
          </View>
        </ScrollView>
      </Sheet>
    );
  }

  function infoSection() {
    const gone = (k: number) => e.info?.[k] === null, set = (k: number, t: string | null | undefined) => { const x = { ...now.current.info }; if (t === undefined) delete x[k]; else x[k] = t; put({ info: x }); setEditing(null); };
    return (
      <View style={[r.white, { paddingVertical: 2 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48 }}>
          <Pressable onPress={() => setInfo(!info)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ fontSize: 15, fontWeight: '700', color: C.ink }}>What students see behind</Text></Pressable>
          <Pressable onPress={() => setView(true)} accessibilityRole="button" accessibilityLabel="Show what students see" style={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 21, color: '#0B5FD7' }}>ⓘ</Text></Pressable>
          <Pressable onPress={() => setInfo(!info)} accessibilityRole="button" accessibilityLabel="Open or close this section" accessibilityState={{ expanded: info }} style={{ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ fontSize: 15, fontWeight: '700', color: C.ink }}>({c.info.filter((_, k) => !gone(k)).length})</Text><Text style={{ fontSize: 16, color: C.accent }}>{info ? '▴' : '▾'}</Text></Pressable>
        </View>
        {info && c.info.map((x, k) => (
          <View key={k} style={{ borderTopWidth: 1, borderTopColor: '#EEEAE0', paddingVertical: 8, gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1, opacity: gone(k) ? 0.5 : 1 }}>
                <Text style={{ fontSize: 12, color: C.muted }}>{x.k}</Text>
                <Text style={{ fontSize: 15, lineHeight: 26, color: C.ink, textAlign: 'left', writingDirection: 'ltr', textDecorationLine: gone(k) ? 'line-through' : 'none' }}>{'\u200e'}<Text style={{ fontSize: 19 }}>{x.he}</Text>{'\u200e'} {e.info?.[k] ?? x.en ?? ''}</Text>
              </View>
              {!readOnly && editing?.i !== k && <Act title={gone(k) ? 'Undo' : x.en ? '✎ Edit' : 'Remove'} onPress={() => (gone(k) ? set(k, undefined) : x.en ? setEditing({ i: k, t: e.info?.[k] ?? x.en }) : set(k, null))} />}
            </View>
            {editing?.i === k && (
              <View style={{ gap: 8 }}>
                <TextInput value={editing.t} onChangeText={(t) => setEditing({ i: k, t })} accessibilityLabel="Text of this line" style={q.input} />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}><Act title="Save" onPress={() => editing.t.trim() && set(k, editing.t.trim())} /><Act title="Remove this line" onPress={() => set(k, null)} /><Act title="Cancel" style={{ borderColor: 'transparent' }} onPress={() => setEditing(null)} /></View>
              </View>
            )}
          </View>
        ))}
      </View>
    );
  }

  /** He changed the main meaning of a card that is linked with another one: asked right away, before the card is confirmed. */
  function linksSheet() {
    const l = toAsk[0] ?? c.links!.filter((x) => e.links?.[x.n]).pop()!;
    const name = /^\d/.test(l.n) ? `card ${l.n}` : 'the new card';
    const done = () => {
      if (!a) return;
      put({ links: { ...now.current.links, [l.n]: a } });
      setA(null);
      if (toAsk.length > 1) return;
      setLinks(false);
      onConfirm(final(), now.current);
    };
    const line = (t: string, h: string, lang: Lang | undefined, old: string, en: string) => (
      <View style={r.white}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={{ fontSize: 12, color: C.muted }}>{t}</Text>{!!lang && <LangPill lang={lang} />}</View>
        <Text style={{ fontSize: 24, lineHeight: 36, color: C.ink, textAlign: 'center' }}>{h}</Text>
        {!!old && <Text style={{ fontSize: 14, color: C.muted, textDecorationLine: 'line-through' }}>{old}</Text>}
        <Text style={{ fontSize: 17, fontWeight: '700', color: C.ink }}>{en}</Text>
      </View>
    );
    return (
      <Sheet onClose={() => setLinks(false)}>
        <SheetHead title="Do these two cards still have the same meaning?" onClose={() => setLinks(false)} />
        <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
          <Text style={r.t}>You changed this card. It is linked with {/^\d/.test(l.n) ? name : 'a new card'}.</Text>
          {line(`This card${/^\d/.test(c.n) ? ` · ${c.n}` : ''}`, he, v.lang, c.today ?? orig.en, m.en)}
          {line(/^\d/.test(l.n) ? `Linked card · ${l.n}` : 'New card', l.he, l.lang, '', l.en)}
          <Act title={`Open ${name} ›`} onPress={() => { setLinks(false); onOpen(l.n); }} />
          <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
            <RadioRow on={a === 'yes'} text="Yes, keep the link" onPress={() => setA('yes')} />
            <RadioRow on={a === 'edit'} text={`Yes, and change ${name} too`} sub="It comes to you next, to be changed." onPress={() => setA('edit')} />
            <RadioRow on={a === 'no'} text="No, remove the link" sub="On both cards." onPress={() => setA('no')} />
          </View>
        </ScrollView>
        <Pressable onPress={done} disabled={!a} accessibilityRole="button" style={[r.confirm, { justifyContent: 'center' }, !a && { opacity: 0.45 }]}><Text style={{ fontSize: 16, fontWeight: '700', color: '#fff' }}>✓ Confirm</Text></Pressable>
      </Sheet>
    );
  }
}

/** A card we propose to take away shows its meanings only after "No, keep this card". */
const hold = (c: RCard, v: ReturnType<typeof viewCard>) => c.boxes.some((b) => b.at === 'word' && !v.answered(b) && b.options.some((o) => o.do?.away));

/** The dark label on the edge of the chosen meaning (owner, 2026-12-30): not like the badges of the sources. */
const tagged = { marginTop: 12, paddingTop: 20 };
const EdgeTag = ({ text }: { text: string }) => (
  <View style={{ position: 'absolute', top: -13, left: 14, backgroundColor: C.accent, borderRadius: 4, paddingHorizontal: 10 }}>
    <Text style={{ fontSize: 12, lineHeight: 22, letterSpacing: 0.6, fontWeight: '700', color: '#fff', textTransform: 'uppercase' }}>{text}</Text>
  </View>
);

function Choice({ on, onPress, children, disabled, name, tag }: { tag?: string; on: boolean; onPress: () => void; children: React.ReactNode; disabled?: boolean; name: string }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="radio" accessibilityLabel={tag ? `${name}. ${tag}` : name} accessibilityState={{ checked: on }} style={{ backgroundColor: on ? '#fff' : C.accentPale, borderColor: on ? C.accent : C.accentLine, borderWidth: 2, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12, flexDirection: 'row', gap: 10, ...(tag ? tagged : {}) }}>
      {!!tag && <EdgeTag text={tag} />}
      <View style={[q.ring, { marginTop: 2 }]}>{on && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: C.accent }} />}</View>
      <View style={{ flex: 1, gap: 5 }}>{children}</View>
    </Pressable>
  );
}

/** A meaning as one line inside a question box; a tap opens its sentence. It keeps the button Kept / + Keep. */
function MeaningRow({ m, n, p, text, on, onKeep, fr, onPlaces }: { m: { en: string; fr?: string }; n: number; p: string; text?: RSentence; on: boolean; onKeep: () => void; fr: boolean; onPlaces: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={[r.white, { paddingVertical: 4, gap: 6 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <View style={{ flex: 1 }}><Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: on ? RED : C.muted }}>{m.en}</Text><Text style={{ fontSize: 12, color: C.muted }}>{plural(n, 'place')}</Text></View><Text style={{ fontSize: 15, color: C.accent }}>{open ? '▴' : '▾'}</Text>
        </Pressable>
        <Pressable onPress={onKeep} accessibilityRole="button" accessibilityLabel={`${on ? 'Kept' : 'Keep'}: ${m.en}`} style={{ minHeight: 36, justifyContent: 'center', borderRadius: 8, paddingHorizontal: 10, backgroundColor: on ? C.sandInk : C.sand }}><Text style={{ fontSize: 12, fontWeight: '700', color: on ? '#fff' : C.sandInk }}>{on ? '✓ Kept' : '+ Keep'}</Text></Pressable>
      </View>
      {open && fr && !!m.fr && <Text style={{ fontSize: 14, color: C.accent, fontStyle: 'italic' }}>{m.fr}</Text>}
      {open && !!p && <Sentence p={p} x={text} />}
      {open && n > 1 && <Act title={`${plural(n, 'place')} ›`} onPress={onPlaces} />}
    </View>
  );
}

/** Change 6: his own words against the sentences students see. Only the sentences with another word are asked. */
function OwnWords({ v, fits, open, onOpen, onFits, hidden, onHide }: { v: ReturnType<typeof viewCard>; fits: Record<string, 'yes' | 'no'>; open: boolean; onOpen: () => void; onFits: (f: Record<string, 'yes' | 'no'>) => void; hidden: (p: string) => boolean; onHide: (p: string, h: boolean) => void }) {
  const [see, setSee] = useState(false);
  const [more, setMore] = useState<Record<string, boolean>>({});
  const { groups, mine, all } = v.words!;
  const na = groups.reduce((a, [, l]) => a + l.length, 0), off = groups.filter(([k]) => fits[k] === 'no').reduce((a, [, l]) => a + l.length, 0);
  const done = groups.every(([k]) => fits[k]);
  return (
    <View style={q.box}>
      <BoxHead title={`Do your words fit ${mine.length ? `the ${na} other` : 'these'} sentence${na > 1 || !mine.length ? 's' : ''}?`} open={open} onPress={onOpen} done={!done ? '' : off === all ? 'Your words fit none of them: we look for other sentences' : `Students will see ${off ? `${all - off} of the` : 'all'} ${all} sentences`} />
      {open && (
        <View style={{ gap: 8, paddingBottom: 10 }}>
          {mine.length ? <Text style={r.t}><Text style={{ fontWeight: '700' }}>{mine.length} of the {all}</Text> student sentences already use your words.</Text> : <Text style={r.t}>None of the {all} student sentences uses your words.</Text>}
          {mine.length > 0 && <Act title={`${see ? 'Hide' : 'See'} the ${plural(mine.length, 'sentence')} ${see ? '▴' : '▾'}`} onPress={() => setSee(!see)} />}
          {see && mine.map((p) => <View key={p} style={{ gap: 4 }}><Sentence p={p} x={v.text(p)} /><Pressable onPress={() => onHide(p, !hidden(p))} accessibilityRole="button" style={{ alignSelf: 'flex-end', minHeight: 36, justifyContent: 'center', borderRadius: 8, paddingHorizontal: 12, backgroundColor: hidden(p) ? C.sand : C.sandInk }}><Text style={{ fontSize: 12, fontWeight: '700', color: hidden(p) ? C.sandInk : '#fff' }}>{hidden(p) ? '+ Keep' : '✓ Kept'}</Text></Pressable></View>)}
          <Text style={r.t}>{mine.length ? `The ${na} other${na > 1 ? 's use' : ' uses'}` : 'They use'} another word, in blue. We add a line to explain it.</Text>
          {groups.map(([k, l]) => (
            <View key={k} style={{ borderTopWidth: 1, borderTopColor: '#E6CF9F', paddingTop: 10, gap: 8 }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: C.ink }}>“{v.text(l[0])?.en[1] ?? k}” · {plural(l.length, 'sentence')}</Text>
              {(more[k] ? l : l.slice(0, 1)).map((p) => <Sentence key={p} p={p} x={v.text(p)} blue line={fits[k] === 'no' ? null : { text: v.text(p)?.en[1] ?? k }} />)}
              {l.length > 1 && <Act title={more[k] ? 'Show only one ▴' : `Show all ${l.length} ▾`} onPress={() => setMore({ ...more, [k]: !more[k] })} />}
              <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 8 }}>
                <RadioRow half on={fits[k] === 'yes'} text="Fits" onPress={() => onFits({ ...fits, [k]: 'yes' })} />
                <RadioRow half on={fits[k] === 'no'} text="Does not fit" onPress={() => onFits({ ...fits, [k]: 'no' })} />
              </View>
              {fits[k] === 'no' && <Text style={{ fontSize: 13, fontWeight: '600', color: RED }}>{l.length > 1 ? `Students will not see these ${l.length} sentences.` : 'Students will not see this sentence.'}</Text>}
            </View>
          ))}
          {!done && <Act title={groups.some(([k]) => fits[k]) ? 'All the others fit' : 'All of them fit'} onPress={() => onFits({ ...Object.fromEntries(groups.map(([k]) => [k, 'yes' as const])), ...fits })} />}
        </View>
      )}
    </View>
  );
}

const r = StyleSheet.create({
  t: { fontSize: 14, lineHeight: 20, color: C.ink },
  white: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 10 },
  green: { backgroundColor: C.goodPale, borderWidth: 1, borderColor: C.goodLine, borderRadius: 12, padding: 12, gap: 6 },
  orange: { backgroundColor: C.sand, borderWidth: 1, borderColor: C.sandInk, borderRadius: 12, padding: 12, gap: 6 },
  blue: { backgroundColor: C.accentPale, borderWidth: 1, borderColor: C.accentLine, borderRadius: 10, padding: 10, gap: 6, marginVertical: 8 },
  panel: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.accent, borderRadius: 10, padding: 10, gap: 8, marginVertical: 8 },
  pill: { height: 28, justifyContent: 'center', backgroundColor: '#FDE2C8', borderRadius: 999, paddingHorizontal: 12 },
  confirm: { minHeight: 56, borderRadius: 12, borderWidth: 2, borderColor: C.good, backgroundColor: C.good, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 6 },
});
