// The one edit card (Idea C + E, decisions of 2026-12-13): the same card for a Core word and a daf term.
// Nothing is pre-selected on a card never reviewed; notes and the ⚑ doubt save at once and never change the
// status; only ✓ Confirm reviews the card. At most 2 other meanings can be kept, each with its sentence.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { C, ContextBox, EnglishHtml, FrToggle, HebrewSentence, s } from '../components/ui';
import {
  ALL_SOURCES, LEX_BY_N, LEVEL_NAMES, LexDecisions, LexEvidence, LexInfo, LexPlaces, LexSources, PlacesSummary, Proposal, SourceName,
  badgeSource, badgeTone, lexPlaces, lexTerm, sourceState,
} from '../lib/lexicon';
import { Reviews } from '../lib/corrections';
import { Target, Validated, confirmCard, readRecord, saveNotes, viaOf } from '../lib/edit';
import { findWord } from '../lib/hebrew';
import { getPage } from '../lib/sefaria';
import { shortPhrase } from '../lib/shared';
import { translateMany } from '../lib/translate';
import { TRACTATES } from '../data/tractates';
import { BadgeOpen, BadgePanel, LegendSheet, NotCheckedSheet, PlacesSheet, Sheet, SrcBadge } from './LexPanels';

type Pick = { kind: 'proposed' } | { kind: 'same'; i: number } | { kind: 'own' } | null;
export type Saved = { decisions?: LexDecisions; reviews?: Reviews };

const label = { fontSize: 12, textTransform: 'uppercase' as const, letterSpacing: 0.6, color: C.muted };

export function EditCard({ target, token, decisions, reviews, validated, info, src, ev, top, nextText, modal, onSaved, onSkip, onConfirmed }: {
  target: Target; token: string; decisions: LexDecisions; reviews: Reviews; validated: Validated;
  info?: LexInfo; src?: LexSources; ev?: LexEvidence;
  top?: React.ReactNode; // the line above the card (pause, where we are, ‹ ›)
  nextText?: string; // "then next word: …"
  modal?: boolean; // opened from a Learn / Test card: "Close" instead of "Skip"
  onSaved: (x: Saved) => void; onSkip: () => void; onConfirmed: () => void;
}) {
  const core = target.kind === 'core';
  const w = core ? LEX_BY_N.get(target.n)! : null;
  const e = target.kind === 'daf' ? target.e : null;
  const rec = useMemo(() => readRecord(target, decisions, reviews), []); // eslint-disable-line react-hooks/exhaustive-deps
  const state = core ? sourceState(src) : 'none';
  const same = core ? src?.same ?? [] : [];
  const others = core ? src?.other ?? [] : [];

  // the card opens on the last choices (nothing chosen if never reviewed)
  const initial: Pick = !rec.reviewed ? null
    : rec.chosen === rec.proposed ? { kind: 'proposed' }
    : (() => { const i = same.findIndex((p) => p.text === rec.chosen); return i >= 0 ? { kind: 'same', i } as Pick : { kind: 'own' } as Pick; })();
  const [pick, setPick] = useState<Pick>(initial);
  const [own, setOwn] = useState(initial?.kind === 'own' ? rec.chosen ?? '' : '');
  const [kept, setKept] = useState<Proposal[]>(rec.extras);
  const [note, setNote] = useState(rec.note ?? '');
  const [mainNote, setMainNote] = useState(rec.mainNote ?? '');
  const [extraNotes, setExtraNotes] = useState<Record<string, string>>(rec.extraNotes);
  const [doubt, setDoubt] = useState(rec.doubt);
  const [doubtWhy, setDoubtWhy] = useState(rec.doubtWhy ?? '');
  const [whyWrong, setWhyWrong] = useState(rec.whyWrong ?? '');
  const [fr, setFr] = useState(false);
  const frProp = target.kind === 'core' ? info?.fr?.check?.proposal : undefined;
  const [useFrProp, setUseFrProp] = useState(!!frProp && rec.mainFr === frProp);
  const [ctx, setCtx] = useState(0);
  const [showCtx, setShowCtx] = useState(true);
  const [badgeOpen, setBadgeOpen] = useState<BadgeOpen | null>(null);
  const [notChecked, setNotChecked] = useState<string | null>(null);
  const [legend, setLegend] = useState(false);
  const [places, setPlaces] = useState<{ summary: PlacesSummary; kind: 'main' | 'alt' } | null>(null);
  const [panel, setPanel] = useState<Proposal | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const chosen = !pick ? '' : pick.kind === 'proposed' ? rec.proposed : pick.kind === 'same' ? same[pick.i].text : own.trim();
  const changed = !!chosen && chosen !== rec.proposed;
  const canConfirm = !!chosen && !busy;
  const via = e && !rec.reviewed ? viaOf(e, validated) : null;

  // notes and the doubt: saved at once (they never change the status)
  const autosave = async (patch: Parameters<typeof saveNotes>[2]) => {
    const x = await saveNotes(token, target, patch);
    onSaved(x);
  };

  const keep = (p: Proposal) => {
    if (kept.some((x) => x.text === p.text)) return setKept(kept.filter((x) => x.text !== p.text));
    setKept([...kept, p]);
  };

  const confirm = async () => {
    if (!canConfirm) return;
    setBusy(true);
    setErr('');
    try {
      // French made in each meaning's Gemara sentence and checked (lexicon-fr) comes first
      const extras = kept.map((p) => ({ ...p, note: extraNotes[p.text] || undefined, fr: p.fr || info?.fr?.alt?.[p.text] }));
      // French for a new main meaning and kept meanings (when a translation key is set on this device)
      let mainFr: string | undefined = changed ? info?.fr?.alt?.[chosen] || undefined : useFrProp ? frProp : undefined;
      try {
        const needMain = changed && !mainFr;
        const need = [...(needMain ? [chosen] : []), ...extras.filter((x) => !x.fr).map((x) => x.text)];
        if (need.length) {
          const out = await translateMany(need);
          if (needMain) mainFr = out.shift();
          extras.filter((x) => !x.fr).forEach((x, i) => { x.fr = out[i]; });
        }
      } catch {
        // no translation key: French stays empty
      }
      const from: SourceName | 'own' | undefined = pick?.kind === 'same' ? same[pick.i].sources[0] : changed ? 'own' : undefined;
      onSaved(await confirmCard(token, target, {
        chosen, from, extras, note: note.trim() || undefined, mainNote: mainNote.trim() || undefined,
        whyWrong: changed ? whyWrong.trim() || undefined : undefined, mainFr, doubt, doubtWhy: doubtWhy.trim() || undefined,
      }));
      onConfirmed();
    } catch (x) {
      setErr((x as Error).message);
      setBusy(false);
    }
  };

  // ---------- the sentence ----------
  const contexts = core ? info?.contexts ?? [] : [];
  const c = core ? contexts[ctx % Math.max(1, contexts.length)] : null;
  const sent = c ? { ref: c.ref, he: c.he, hlStart: c.hlStart, hlEnd: c.hlEnd, enHtml: c.enHtml }
    : e ? { ref: e.ref, he: e.sentenceHe, hlStart: e.hlStart, hlEnd: e.hlEnd, enHtml: e.sentenceEnHtml } : null;
  const phrase = useMemo(() => (sent ? shortPhrase(sent.he, sent.hlStart, sent.hlEnd, 6, 22) : null), [sent?.he, sent?.hlStart]); // eslint-disable-line react-hooks/exhaustive-deps

  const tint = state === 'agree' ? { on: C.good, pale: C.goodPale, line: C.goodLine, soft: C.goodSoft, ink: C.goodInk } : { on: C.accent, pale: C.accentPale, line: C.accentLine, soft: C.accentSoft, ink: C.accent };
  const optionStyle = (on: boolean) => ({
    backgroundColor: on ? '#fff' : tint.pale, borderColor: on ? tint.on : tint.line, borderWidth: 2, borderRadius: 14,
    paddingVertical: 10, paddingHorizontal: 12, flexDirection: 'row' as const, gap: 10,
  });
  const unchecked = core ? ALL_SOURCES.filter((x) => !(src?.checked ?? []).includes(x)) : ALL_SOURCES.filter((x) => x !== 'Sefaria');
  const word = core ? w!.he : e!.he;
  const term = core ? lexTerm(w!) : e!.he;
  const placesOf = (text: string) => ev?.places?.alt[text];
  const customs = kept.filter((p) => !others.some((o) => o.text === p.text));

  const reviewBadge = rec.reviewed
    ? { text: `✓ Reviewed${rec.by ? ` by ${rec.by}` : ''} · ${rec.date?.slice(0, 10)}`, bg: C.goodSoft, ink: C.goodInk }
    : via ? { text: `✓ via ${via} · no review needed`, bg: C.goodPale, ink: C.goodInk }
    : rec.outdated ? { text: core ? 'Reviewed before the Lexique changed · review again' : 'Reviewed before the app’s meaning changed · review again', bg: C.warnSoft, ink: C.warnInk }
    : { text: 'Not reviewed yet', bg: '#F1EDE4', ink: C.muted };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24, gap: 12 }} keyboardShouldPersistTaps="handled">
        {top}

        {/* the word */}
        <View style={s.card}>
          <View style={[s.row, { justifyContent: 'space-between', gap: 8 }]}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: core ? C.gold : C.muted, flexShrink: 1 }}>
              {core ? `★ Core · Niveau ${w!.level} · ${LEVEL_NAMES[w!.level]} · N° ${w!.n}` : `Daf · ${e!.ref.replace(/:\d+$/, '')}`}
            </Text>
            <FrToggle on={fr} onChange={setFr} />
          </View>
          <View style={[s.row, { gap: 6, flexWrap: 'wrap', marginTop: 4 }]}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: reviewBadge.ink, backgroundColor: reviewBadge.bg, borderRadius: 6, overflow: 'hidden', paddingHorizontal: 7, paddingVertical: 2 }}>{reviewBadge.text}</Text>
            {doubt && <Text style={{ fontSize: 12, fontWeight: '700', color: C.warnInk, backgroundColor: C.warnSoft, borderRadius: 6, overflow: 'hidden', paddingHorizontal: 7, paddingVertical: 2 }}>⚑ Doubt</Text>}
          </View>
          <Text style={[s.word, { paddingHorizontal: 12 }]}>{core && info?.gemaraForm ? info.gemaraForm : word}</Text>
          {core && !!info?.gemaraForm && <Text style={[s.muted, { fontSize: 13, textAlign: 'center' }]}>Lexique: {word} · not in the Gemara as written, the Gemara form is shown</Text>}
          {(src?.warnings ?? []).map((t, i) => (
            <View key={i} style={s.warnBox}><Text style={s.warnText}>⚠ {t}</Text></View>
          ))}
          {core && info?.vowels === 'differs' && !src?.warnings?.length && (
            <View style={s.warnBox}><Text style={s.warnText}>⚠ The vowels differ from Sefaria, which usually writes {info.sefariaForm}. The sentence below may be another word with the same letters.</Text></View>
          )}
          {core && !info?.contexts.length && (
            <View style={s.warnBox}><Text style={s.warnText}>⚠ This word was not found in the Bavli text (it may be a later term, or written differently).</Text></View>
          )}
          {!!sent && !!phrase && (showCtx ? (
            <>
              <View style={[s.row, { justifyContent: 'space-between', marginTop: 12, marginBottom: 4 }]}>
                <Text style={label}>{sent.ref}</Text>
                <View style={[s.row, { gap: 6 }]}>
                  {contexts.length > 1 && <SmallBtn title="Another ›" onPress={() => setCtx(ctx + 1)} />}
                  <SmallBtn title="Hide ▴" onPress={() => setShowCtx(false)} />
                </View>
              </View>
              <View style={s.phraseBox}>
                <HebrewSentence text={sent.he.slice(phrase.start, phrase.end)} start={sent.hlStart - phrase.start} end={sent.hlEnd - phrase.start} size={20} />
                <EnglishHtml html={sent.enHtml} style={{ marginTop: 6 }} />
              </View>
              {core && !!ev?.places?.main && (
                <View style={[s.row, { justifyContent: 'space-between', gap: 8, marginTop: 10 }]}>
                  <Text style={[s.muted, { flex: 1, fontSize: 13, color: C.inkSoft }]}>Same meaning in <Text style={{ fontWeight: '700', color: C.ink }}>{ev.places.main.count} of {ev.places.sampled} places</Text> checked · {ev.places.main.tractates} tractate{ev.places.main.tractates > 1 ? 's' : ''}</Text>
                  <SmallBtn title="All places ›" onPress={() => setPlaces({ summary: ev.places!.main!, kind: 'main' })} />
                </View>
              )}
              {!!e && <ContextBox key={e.id} e={e} translations />}
            </>
          ) : (
            <Pressable onPress={() => setShowCtx(true)} style={[s.ctxBtn, { marginTop: 14 }]}><Text style={s.ctxBtnText}>Show the sentence ▾</Text></Pressable>
          ))}
        </View>

        {/* main meaning: choose one (nothing pre-selected on a card never reviewed) */}
        <View style={{ backgroundColor: tint.soft, borderRadius: 14, padding: 12, gap: 8 }}>
          <View style={[s.row, { justifyContent: 'space-between', gap: 8 }]}>
            <Text style={[label, { flex: 1, color: tint.ink, fontWeight: '700' }]}>{state === 'agree' ? 'Main meaning · all sources agree' : 'Main meaning · choose one'}</Text>
            <Pressable onPress={() => setLegend(true)} accessibilityLabel="What the badge colours mean" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, borderWidth: 1, borderColor: C.accent, backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 10, opacity: pressed ? 0.7 : 1 })}>
              <Text style={{ color: C.accent, fontSize: 13, fontWeight: '700' }}>ⓘ Badges</Text>
            </Pressable>
          </View>
          {!rec.reviewed && !pick && <Text style={[s.muted, { fontSize: 13 }]}>Tap the right meaning, then ✓ Confirm.</Text>}

          <Pressable onPress={() => setPick(pick?.kind === 'proposed' ? null : { kind: 'proposed' })} style={optionStyle(pick?.kind === 'proposed')}>
            <Radio on={pick?.kind === 'proposed'} color={tint.on} />
            <View style={{ flex: 1, gap: 5 }}>
              <View style={[s.row, { flexWrap: 'wrap', gap: 4 }]}>
                {core && (src?.badges?.length ? src.badges : src?.agree ?? []).flatMap((a) => {
                  const tone = badgeTone(a, 'agree');
                  const open = (source: SourceName | 'Aligner', badge: string, t = tone) => () => setBadgeOpen({ badge, source, tone: t, meaning: w!.en });
                  const name = a.replace(/ ✓✓$/, '');
                  const out = [<SrcBadge key={a} name={name} tone={tone} onPress={open(badgeSource(a), name)} />];
                  if (a.endsWith('✓✓')) out.push(<SrcBadge key={`${a}-al`} name="Aligner" tone="agree" onPress={open('Aligner', 'Aligner', 'agree')} />);
                  return out;
                })}
                {!core && <Text style={[s.muted, { fontSize: 12 }]}>From Sefaria’s translation of this sentence</Text>}
                {unchecked.map((x) => <SrcBadge key={x} name={x} tone="none" onPress={() => setNotChecked(x)} />)}
              </View>
              <Text style={{ fontSize: 17, fontWeight: '700', color: pick?.kind === 'proposed' ? C.ink : C.inkSoft }}>{rec.proposed}</Text>
              {core && src?.share != null && <Text style={[s.muted, { fontSize: 12 }]}>This meaning in {Math.round(src.share * 100)}% of the places sampled</Text>}
              {core && !!info?.nuances?.length && <Text style={[s.muted, { fontSize: 12 }]}>Same meaning, other wording (a dictionary): {info.nuances.map((x) => (x.ref ? `${x.text} · ${x.ref.replace(/:\d+$/, '')}` : x.text)).join('; ')} · shown to learners with the ⓘ note</Text>}
              {fr && core && <Text style={{ fontSize: 15, color: C.accent, fontStyle: 'italic' }}>{useFrProp && frProp ? frProp : w!.fr}</Text>}
              {core && !!info?.fr?.check && (
                <View style={{ gap: 6, padding: 10, borderRadius: 10, backgroundColor: C.warnSoft }}>
                  <Text style={{ fontSize: 13 }}><Text style={{ fontWeight: '700', color: C.warnInk }}>French check:</Text> «{info.fr.check.proposal}» fits this meaning better than «{w!.fr}»{info.fr.check.why ? ` · ${info.fr.check.why}` : ''}</Text>
                  <Pressable accessibilityRole="button" onPress={() => setUseFrProp((v) => !v)}
                    style={{ alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 8, borderWidth: 1.5, borderColor: C.warnInk, backgroundColor: useFrProp ? C.warnInk : 'transparent' }}>
                    <Text style={{ fontWeight: '700', color: useFrProp ? '#fff' : C.warnInk }}>{useFrProp ? `✓ Using «${info.fr.check.proposal}» · tap to undo` : 'Use this French'}</Text>
                  </Pressable>
                  {useFrProp !== (rec.mainFr === frProp) && <Text style={[s.muted, { fontSize: 12 }]}>Saved when you press Confirm.</Text>}
                </View>
              )}
              {fr && !core && !!e!.meaningFr && <Text style={{ fontSize: 15, color: C.accent, fontStyle: 'italic' }}>{e!.meaningFr}</Text>}
            </View>
          </Pressable>
          {same.map((p, i) => {
            const on = pick?.kind === 'same' && pick.i === i;
            return (
              <Pressable key={i} onPress={() => setPick(on ? null : { kind: 'same', i })} style={optionStyle(on)}>
                <Radio on={on} color={C.accent} />
                <View style={{ flex: 1, gap: 5 }}>
                  <View style={[s.row, { flexWrap: 'wrap', gap: 4 }]}>{(p.badges?.length ? p.badges : p.sources).map((x) => <SrcBadge key={x} name={x} tone="differ" onPress={() => setBadgeOpen({ badge: x, source: badgeSource(x), tone: 'differ', meaning: p.text, sameText: p.text })} />)}</View>
                  <Text style={{ fontSize: 17, fontWeight: '700', color: on ? C.ink : C.inkSoft }}>{p.text}</Text>
                  {!!p.srcText && <Text style={[s.muted, { fontSize: 12 }]}>“{p.srcText}”</Text>}
                </View>
              </Pressable>
            );
          })}
          <View style={{ backgroundColor: pick?.kind === 'own' ? '#fff' : tint.pale, borderColor: pick?.kind === 'own' ? tint.on : tint.line, borderWidth: 2, borderRadius: 14, padding: 10, gap: 4 }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: C.ink }}>{state === 'agree' ? 'Not right? Type your own meaning' : 'None of these? Type your own meaning'}</Text>
            <LockedInput value={own} onChange={setOwn} placeholder="Meaning in English" big
              onFocus={() => setPick({ kind: 'own' })} onTapLocked={() => setPick(pick?.kind === 'own' ? null : { kind: 'own' })} selected={pick?.kind === 'own'} />
          </View>

          {/* note on the main meaning, and why the proposed meaning was wrong */}
          <NoteField title="Note on this meaning" who="learners" value={mainNote} max={120}
            onChange={setMainNote} onSave={(v) => autosave({ mainNote: v })} />
          {changed && (
            <View style={{ backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 10, gap: 4 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: C.ink }}>Why was it wrong? <Text style={{ fontWeight: '400', color: C.muted }}>(private · helps improve the app)</Text></Text>
              <LockedInput value={whyWrong} onChange={setWhyWrong} multiline placeholder="e.g. Sefaria added a name, too literal, another sense here…" />
            </View>
          )}
        </View>

        {/* other meanings: kept = tested, each with its sentence */}
        <View style={{ backgroundColor: C.sand, borderRadius: 14, padding: 12, gap: 8 }}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={[label, { color: C.sandInk, fontWeight: '700' }]}>Other meanings</Text>
            <Text style={[s.muted, { fontSize: 12 }]}>{kept.length} kept · kept = tested</Text>
          </View>
          {[...others, ...customs].map((p, i) => {
            const on = kept.some((x) => x.text === p.text);
            const canKeep = !!(p.ref && p.he);
            return (
              <View key={`${p.text}-${i}`} style={{ backgroundColor: on ? '#fff' : C.sandPale, borderColor: on ? C.sandInk : C.sandLine, borderWidth: 2, borderRadius: 14, padding: 10, gap: 6 }}>
                <Pressable onPress={() => canKeep && keep(p)} style={{ flexDirection: 'row', gap: 10 }}>
                  <Radio on={on} color={C.sandInk} />
                  <View style={{ flex: 1, gap: 5 }}>
                    <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
                      {p.own ? <SrcBadge name="Your meaning" tone="alt" /> : (p.badges?.length ? p.badges : p.sources).map((x) => <SrcBadge key={x} name={x} tone="alt" />)}
                      {!!p.ref && (
                        <Pressable onPress={() => setPanel(p)} hitSlop={6}><Text style={{ color: C.accent, fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' }}>{p.ref}</Text></Pressable>
                      )}
                      {!p.ref && !!p.detail && <Text style={[s.muted, { fontSize: 12 }]}>{p.detail}</Text>}
                      {!!p.form && <Text style={[s.muted, { fontSize: 12 }]}>other form: {p.form}</Text>}
                      {p.isNew && !on && <Text style={{ fontSize: 11, fontWeight: '700', color: C.warnInk, backgroundColor: C.warnSoft, borderRadius: 6, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1 }}>New meaning to review</Text>}
                    </View>
                    <Text style={{ fontSize: 17, fontWeight: '700', color: on ? C.ink : C.inkSoft }}>{p.text}</Text>
                    {fr && !!(p.fr || info?.fr?.alt?.[p.text]) && <Text style={{ fontSize: 14, color: C.accent, fontStyle: 'italic' }}>{p.fr || info?.fr?.alt?.[p.text]}</Text>}
                    {!canKeep && (p.searched
                      ? <View style={{ gap: 4 }}>
                          <Text style={{ alignSelf: 'flex-start', fontSize: 12, fontWeight: '800', color: '#fff', backgroundColor: C.bad, borderRadius: 6, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 2 }}>⚠ Not found in the Gemara · hidden from learners</Text>
                          {!!p.forms?.length && <Text style={[s.muted, { fontSize: 12, writingDirection: 'rtl', textAlign: 'left' }]}>{p.forms.slice(0, 8).join(' · ')}</Text>}
                          <Text style={[s.muted, { fontSize: 12 }]}>{p.read != null ? `${p.read} of the ${p.places ?? p.read} places with ${p.forms?.length ? `these ${p.forms.length > 1 ? `${p.forms.length} forms` : 'form'}` : 'this word'} read in context` : 'Searched in the Gemara'}{p.unread ? ` · ${p.unread} places without any clue not read yet (very common word)` : ''}{p.disputed?.length ? ` · the two reads disagreed on ${p.disputed.join(', ')}` : ''}. Can’t be taught or tested · if it should be deleted, say so in the card note.</Text>
                        </View>
                      : <Text style={[s.muted, { fontSize: 12 }]}>No sentence for this meaning: it can’t be kept (mention it in a note).</Text>)}
                    {p.share != null && <Text style={[s.muted, { fontSize: 12 }]}>{Math.round(p.share * 100)}% of places</Text>}
                    {!!placesOf(p.text) && (
                      <Pressable onPress={() => setPlaces({ summary: placesOf(p.text)!, kind: 'alt' })} style={({ pressed }) => ({ alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center', borderWidth: 1, borderColor: C.sandInk, backgroundColor: '#fff', borderRadius: 8, paddingHorizontal: 10, opacity: pressed ? 0.7 : 1 })}>
                        <Text style={{ color: C.sandInk, fontSize: 13, fontWeight: '600' }}>{placesOf(p.text)!.count} place{placesOf(p.text)!.count > 1 ? 's' : ''} ›</Text>
                      </Pressable>
                    )}
                  </View>
                  {canKeep && <Text style={{ alignSelf: 'center', borderRadius: 8, overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 4, fontSize: 12, fontWeight: '700', backgroundColor: on ? C.sandInk : C.sand, color: on ? '#fff' : C.sandInk }}>{on ? '✓ Kept' : '+ Keep'}</Text>}
                </Pressable>
                {on && (
                  <NoteField title="Note on this meaning" who="learners" value={extraNotes[p.text] ?? ''} max={120}
                    onChange={(v) => setExtraNotes({ ...extraNotes, [p.text]: v })} onSave={(v) => autosave({ extraNotes: { ...extraNotes, [p.text]: v } })} />
                )}
              </View>
            );
          })}
          <Pressable onPress={() => setAdding(true)} style={{ alignSelf: 'flex-start', borderWidth: 1, borderStyle: 'dashed', borderColor: C.sandInk, borderRadius: 10, paddingHorizontal: 12, minHeight: 40, justifyContent: 'center' }}>
            <Text style={{ color: C.sandInk, fontSize: 14, fontWeight: '700' }}>+ Add another meaning</Text>
          </Pressable>
        </View>

        {/* note for the card */}
        <View style={[s.card, { marginBottom: 0, padding: 12, gap: 2 }]}>
          <NoteField title="Note for the card" who="private" value={note} onChange={setNote} onSave={(v) => autosave({ note: v })} multiline />
        </View>

        {/* ⚑ doubt: a flag, not a status */}
        <View style={[s.card, { marginBottom: 0, padding: 12, gap: 6 }]}>
          <View style={[s.row, { justifyContent: 'space-between', gap: 8 }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 15, fontWeight: '700', color: C.ink }}>⚑ Doubt</Text>
              <Text style={[s.muted, { fontSize: 12 }]}>Something bothers you: find it again in “⚑ Doubts”. Never shown to learners; Confirm keeps it.</Text>
            </View>
            <Switch value={doubt} onValueChange={(v) => { setDoubt(v); autosave({ doubt: v, doubtWhy: v ? doubtWhy.trim() || undefined : undefined }).catch((x) => setErr((x as Error).message)); }} />
          </View>
          {doubt && (
            <TextInput value={doubtWhy} onChangeText={setDoubtWhy} onBlur={() => autosave({ doubt: true, doubtWhy: doubtWhy.trim() || undefined }).catch((x) => setErr((x as Error).message))}
              placeholder="Why? (optional)" placeholderTextColor={C.muted} style={[s.input, { marginVertical: 0 }]} />
          )}
        </View>
        {!!err && <Text style={{ color: C.bad }}>{err}</Text>}
      </ScrollView>

      {/* bottom bar: Skip / ✓ Confirm */}
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 18, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.bg }}>
        <Pressable onPress={onSkip} disabled={busy} style={{ flex: 1, minHeight: 56, borderRadius: 12, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: C.accent, fontSize: 16, fontWeight: '600' }}>{modal ? 'Close' : 'Skip ›'}</Text>
        </Pressable>
        <Pressable onPress={confirm} disabled={!canConfirm}
          style={({ pressed }) => ({ flex: 2.4, minHeight: 56, borderRadius: 12, backgroundColor: C.good, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, opacity: !canConfirm || pressed ? 0.45 : 1 })}>
          <View style={{ flexShrink: 1 }}>
            <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>{busy ? 'Saving…' : '✓ Confirm'}</Text>
            <Text style={{ color: '#fff', fontSize: 12, opacity: 0.9 }} numberOfLines={1}>
              {!pick ? 'Choose the main meaning first' : `${kept.length ? `+ ${kept.length} extra meaning${kept.length > 1 ? 's' : ''} · ` : ''}${nextText ?? ''}`}
            </Text>
          </View>
          <Text style={{ color: '#fff', fontSize: 22, fontWeight: '700' }}>→</Text>
        </Pressable>
      </View>

      {badgeOpen && <BadgePanel open={badgeOpen} ev={ev} word={word.replace(/[?!]/g, '')} onClose={() => setBadgeOpen(null)} />}
      {notChecked && <NotCheckedSheet source={notChecked} onClose={() => setNotChecked(null)} />}
      {legend && <LegendSheet onClose={() => setLegend(false)} />}
      {places && core && <PlacesSheet n={target.n} summary={places.summary} kind={places.kind} hereRef={ev?.main.ref} onClose={() => setPlaces(null)} />}
      {panel && <PassagePanel p={panel} kept={kept.some((x) => x.text === panel.text)} onClose={() => setPanel(null)} onKeep={() => { keep(panel); setPanel(null); }} />}
      {adding && (
        <AddMeaningSheet n={core ? target.n : null} term={term} mainText={chosen || rec.proposed} onClose={() => setAdding(false)}
          onKeep={(p, n) => { setKept([...kept, p]); if (n) setExtraNotes({ ...extraNotes, [p.text]: n }); setAdding(false); }} />
      )}
    </View>
  );
}

function Radio({ on, color }: { on: boolean; color: string }) {
  return (
    <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: color, alignItems: 'center', justifyContent: 'center', marginTop: 2 }}>
      {on && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />}
    </View>
  );
}

function SmallBtn({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ borderWidth: 1, borderColor: C.accent, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 3, minHeight: 32, justifyContent: 'center' }}>
      <Text style={{ color: C.accent, fontSize: 13, fontWeight: '600' }}>{title}</Text>
    </Pressable>
  );
}

/**
 * A note: closed by default. "✎ Note" when there is none, its text in short with ✎ in front when there is one.
 * Saved when the field is left (✓ Saved).
 */
export function NoteField({ title, who, value, onChange, onSave, max, multiline }: {
  title: string; who: 'learners' | 'private'; value: string; onChange: (v: string) => void; onSave: (v: string) => Promise<void>; max?: number; multiline?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<'' | 'saving' | 'saved' | 'error'>('');
  const savedValue = useRef(value);
  const whoLine = who === 'learners' ? 'Learners see it as ⓘ next to the meaning' : '🔒 Private · reviewers only';
  const leave = async () => {
    const v = value.trim();
    if (v === savedValue.current.trim()) return setOpen(false);
    setState('saving');
    try {
      await onSave(v);
      savedValue.current = v;
      setState('saved');
      setOpen(false);
    } catch {
      setState('error');
    }
  };
  const head = (
    <View style={[s.row, { justifyContent: 'space-between', gap: 8 }]}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: C.ink }}>{title}</Text>
        <Text style={[s.muted, { fontSize: 12 }]}>{state === 'saving' ? 'Saving…' : state === 'error' ? 'Not saved · tap outside to retry' : whoLine}</Text>
      </View>
      {!open && state === 'saved' && <Text style={{ color: C.good, fontSize: 12, fontWeight: '700' }}>✓ Saved</Text>}
      {!open && <PencilBtn label={value.trim() ? '✎ Edit' : '✎ Add'} onPress={() => setOpen(true)} />}
    </View>
  );
  return (
    <View style={{ gap: 6, backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 10 }}>
      {head}
      {open ? (
        <>
          <TextInput value={value} onChangeText={(t) => onChange(max ? t.slice(0, max) : t)} onBlur={leave} autoFocus multiline={multiline}
            placeholder={multiline ? 'For you and the other reviewers…' : 'e.g. with a negation; in questions'} placeholderTextColor={C.muted}
            style={[s.input, { marginVertical: 0, backgroundColor: '#fff' }, multiline && { minHeight: 64, textAlignVertical: 'top' }]} />
          {!!max && <Text style={[s.muted, { fontSize: 11, textAlign: 'right' }]}>{value.length} / {max}</Text>}
        </>
      ) : !!value.trim() && (
        <Pressable onPress={() => setOpen(true)} accessibilityLabel={`${title}: ${value}`}>
          <Text style={{ color: C.inkSoft, fontSize: 15 }}>{value.trim()}</Text>
        </Pressable>
      )}
    </View>
  );
}

function PencilBtn({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={6} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 32, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: C.accent, backgroundColor: '#fff', opacity: pressed ? 0.7 : 1 })}>
      <Text style={{ color: C.accent, fontSize: 13, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

/** A typed field: once filled it is shown greyed and locked; ✎ unlocks it, leaving the field locks it again. */
function LockedInput({ value, onChange, placeholder, multiline, big, onFocus, onTapLocked, selected }: {
  value: string; onChange: (v: string) => void; placeholder: string; multiline?: boolean; big?: boolean;
  onFocus?: () => void; onTapLocked?: () => void; selected?: boolean;
}) {
  const [editing, setEditing] = useState(!value.trim());
  if (!editing && value.trim()) {
    return (
      <View style={[s.row, { gap: 8, alignItems: 'flex-start' }]}>
        <Pressable onPress={onTapLocked} disabled={!onTapLocked} style={{ flex: 1, backgroundColor: '#F1EDE4', borderRadius: 10, borderWidth: 1, borderColor: C.border, padding: 10 }}>
          <Text style={{ color: selected ? C.ink : C.muted, fontSize: big ? 17 : 15, fontWeight: big ? '700' : '400' }}>{value.trim()}</Text>
        </Pressable>
        <PencilBtn label="✎" onPress={() => { setEditing(true); onFocus?.(); }} />
      </View>
    );
  }
  return (
    <TextInput value={value} onChangeText={onChange} onFocus={onFocus} onBlur={() => value.trim() && setEditing(false)} autoFocus={!!value.trim()}
      multiline={multiline} placeholder={placeholder} placeholderTextColor={C.muted}
      style={[s.input, { marginVertical: 0, paddingVertical: 10 }, multiline && { minHeight: 56, textAlignVertical: 'top' }]} />
  );
}

/** The passage where a source gives another meaning. */
function PassagePanel({ p, kept, onClose, onKeep }: { p: Proposal; kept: boolean; onClose: () => void; onKeep: () => void }) {
  return (
    <Sheet onClose={onClose}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <View style={[s.row, { gap: 6, flex: 1, flexWrap: 'wrap' }]}>{p.own ? <SrcBadge name="Your meaning" tone="alt" /> : p.sources.map((x: SourceName) => <SrcBadge key={x} name={x} tone="alt" />)}<Text style={{ fontSize: 19, fontWeight: '700', color: C.ink }}>{p.ref}</Text></View>
        <Pressable onPress={onClose} accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 22, color: C.muted }}>✕</Text></Pressable>
      </View>
      <ScrollView style={s.card}>
        {!!p.he && (
          <>
            <Text style={label}>{p.ref}</Text>
            <View style={[s.phraseBox, { marginTop: 4 }]}>
              <HebrewSentence text={p.he} start={p.hlStart} end={p.hlEnd} size={20} />
              {!!p.enHtml && <EnglishHtml html={p.enHtml} style={{ marginTop: 6 }} />}
            </View>
          </>
        )}
        <Text style={[label, { marginTop: p.he ? 12 : 0 }]}>{p.own ? 'Your meaning' : `${p.sources.join(' · ')} here`}</Text>
        <Text style={[s.meaningMain, { marginTop: 4 }]}>{p.text}</Text>
        {!!p.srcText && <Text style={[s.body, { marginTop: 8 }]}>{p.srcText}</Text>}
        {!!p.detail && <Text style={[s.muted, { marginTop: 8, fontSize: 13 }]}>{p.detail}</Text>}
      </ScrollView>
      <View style={[s.row, { gap: 8 }]}>
        <Pressable onPress={onClose} style={{ flex: 1, minHeight: 50, borderRadius: 12, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: C.accent, fontSize: 16, fontWeight: '600' }}>Back</Text>
        </Pressable>
        {!!(p.ref && p.he) && (
          <Pressable onPress={onKeep} style={{ flex: 1.6, minHeight: 50, borderRadius: 12, backgroundColor: C.sandInk, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>{kept ? '✓ Kept · tap to remove' : '+ Keep this meaning'}</Text>
          </Pressable>
        )}
      </View>
    </Sheet>
  );
}

/** Every daf of a tractate, from its first to its last page (2a, 2b, 3a…). */
function dafimOf(t: { sefaria: string; first: string; last: string }): string[] {
  const n = (x: string) => Number(x.slice(0, -1)) * 2 + (x.endsWith('b') ? 1 : 0);
  const out: string[] = [];
  for (let i = n(t.first); i <= n(t.last); i++) out.push(`${Math.floor(i / 2)}${i % 2 ? 'b' : 'a'}`);
  return out;
}

type Sent = { ref: string; he: string; hlStart: number; hlEnd: number; enHtml: string };

/**
 * "+ Add another meaning": the meaning in English and its sentence (required) — a place already sorted by meaning
 * ("Suggested"), or any sentence of a chosen daf where the word appears. Optional note.
 */
export function AddMeaningSheet({ n, term, mainText, onClose, onKeep, free }: {
  n: number | null; term: string; mainText: string; onClose: () => void; onKeep: (p: Proposal, note: string) => void;
  free?: boolean; // the review card (owner, 2026-12-31): the sentence is not required, and the French can be typed
}) {
  const [text, setText] = useState('');
  const [sent, setSent] = useState<Sent | null>(null);
  const [note, setNote] = useState('');
  const [french, setFrench] = useState('');
  const [sorted, setSorted] = useState<LexPlaces | null>(null);
  const [tractate, setTractate] = useState<string | null>(null);
  const [daf, setDaf] = useState<string | null>(null);
  const [open, setOpen] = useState<'t' | 'd' | null>(null);
  const [found, setFound] = useState<Sent[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (n != null) lexPlaces(n).then(setSorted).catch(() => setSorted(null));
  }, [n]);
  useEffect(() => {
    if (!tractate || !daf) return;
    let live = true;
    setLoading(true);
    setFound(null);
    setErr('');
    getPage(`${tractate} ${daf}`).then((p) => {
      if (!live) return;
      const out: Sent[] = [];
      for (const sg of p.segments) {
        const m = findWord(sg.he, term);
        if (m) out.push({ ref: sg.ref, he: sg.he, hlStart: m.start, hlEnd: m.end, enHtml: sg.enHtml });
      }
      setFound(out);
    }).catch((x) => live && setErr((x as Error).message)).finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [tractate, daf, term]);

  const t = TRACTATES.find((x) => x.sefaria === tractate);
  const suggested = (sorted?.groups ?? []).filter((g) => g.meaning !== mainText && !g.other).flatMap((g) => g.places.filter((p): p is Sent => !!p.he && p.enHtml != null).slice(0, 6).map((p) => ({ g: g.meaning, p })));
  const ok = !!text.trim() && (!!sent || !!free);

  const SentRow = ({ x, sub }: { x: Sent; sub?: string }) => {
    const on = sent?.ref === x.ref && sent?.hlStart === x.hlStart;
    const ph = shortPhrase(x.he, x.hlStart, x.hlEnd, 5, 16);
    return (
      <Pressable onPress={() => setSent(x)} style={{ borderWidth: 2, borderColor: on ? C.sandInk : C.border, backgroundColor: on ? '#fff' : C.sandPale, borderRadius: 10, padding: 8, gap: 2 }}>
        <Text style={{ fontSize: 12, fontWeight: '700', color: C.accent }}>{x.ref}{sub ? <Text style={{ color: C.muted, fontWeight: '400' }}> · {sub}</Text> : null}</Text>
        <HebrewSentence text={x.he.slice(ph.start, ph.end)} start={x.hlStart - ph.start} end={x.hlEnd - ph.start} size={17} />
      </Pressable>
    );
  };

  return (
    <Sheet onClose={onClose} tall>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={{ fontSize: 19, fontWeight: '700', color: C.ink }}>Add another meaning</Text>
        <Pressable onPress={onClose} accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 22, color: C.muted }}>✕</Text></Pressable>
      </View>
      <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
        <Text style={label}>Meaning in English</Text>
        <TextInput value={text} onChangeText={setText} accessibilityLabel="Meaning in English" placeholder="e.g. know how to" placeholderTextColor={C.muted} style={[s.input, { marginVertical: 0, backgroundColor: '#fff' }]} />
        {!!free && <><Text style={label}>Meaning in French (optional)</Text>
          <TextInput value={french} onChangeText={setFrench} accessibilityLabel="Meaning in French" placeholder="e.g. savoir faire" placeholderTextColor={C.muted} style={[s.input, { marginVertical: 0, backgroundColor: '#fff' }]} /></>}
        <Text style={label}>{free ? 'Its sentence (optional)' : 'Its sentence (required)'}</Text>
        {!!free && <Text style={[s.muted, { fontSize: 13 }]}>Without a sentence the meaning is saved. We then look for its places, and students see it once it has a sentence.</Text>}
        {!!suggested.length && (
          <>
            <Text style={{ fontSize: 13, fontWeight: '700', color: C.ink }}>Suggested · places already sorted by meaning</Text>
            {suggested.map(({ g, p }, i) => <SentRow key={`${p.ref}-${i}`} x={p} sub={g} />)}
          </>
        )}
        <Text style={{ fontSize: 13, fontWeight: '700', color: C.ink }}>{suggested.length ? 'Or choose by tractate / daf' : 'Choose by tractate / daf'}</Text>
        <View style={[s.row, { gap: 8, alignItems: 'flex-start' }]}>
          <View style={{ flex: 1.4 }}>
            <Pressable onPress={() => setOpen(open === 't' ? null : 't')} style={[s.input, { marginVertical: 0, flexDirection: 'row', justifyContent: 'space-between' }]}>
              <Text style={{ fontSize: 15, color: C.ink }} numberOfLines={1}>{tractate ?? 'Tractate'}</Text><Text style={{ color: C.accent }}>▾</Text>
            </Pressable>
          </View>
          <View style={{ flex: 1 }}>
            <Pressable onPress={() => tractate && setOpen(open === 'd' ? null : 'd')} style={[s.input, { marginVertical: 0, flexDirection: 'row', justifyContent: 'space-between' }]}>
              <Text style={{ fontSize: 15, color: tractate ? C.ink : C.muted }}>{daf ?? 'Daf'}</Text><Text style={{ color: C.accent }}>▾</Text>
            </Pressable>
          </View>
        </View>
        {open && (
          <ScrollView style={{ maxHeight: 220, borderWidth: 1, borderColor: C.border, borderRadius: 10, backgroundColor: '#fff' }} nestedScrollEnabled>
            {(open === 't' ? TRACTATES.map((x) => x.sefaria) : t ? dafimOf(t) : []).map((v, i) => (
              <Pressable key={v} onPress={() => { if (open === 't') { setTractate(v); setDaf(null); } else setDaf(v); setOpen(null); }} style={{ paddingVertical: 9, paddingHorizontal: 12, borderTopWidth: i ? 1 : 0, borderTopColor: C.border }}>
                <Text style={{ fontSize: 15, color: C.ink }}>{v}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}
        {loading && <Text style={s.muted}>Loading the daf…</Text>}
        {!!err && <Text style={{ color: C.bad }}>{err}</Text>}
        {found && !found.length && <Text style={s.muted}>The word is not on this daf.</Text>}
        {found?.map((x) => <SentRow key={`${x.ref}-${x.hlStart}`} x={x} />)}
        {!!sent && (
          <View style={[s.phraseBox, { backgroundColor: '#fff' }]}>
            <Text style={label}>Chosen · {sent.ref}</Text>
            <HebrewSentence text={sent.he} start={sent.hlStart} end={sent.hlEnd} size={18} />
            <EnglishHtml html={sent.enHtml} style={{ marginTop: 6 }} />
          </View>
        )}
        <Text style={label}>Note (optional)</Text>
        <TextInput value={note} onChangeText={(v) => setNote(v.slice(0, 120))} placeholder="Shown under this meaning" placeholderTextColor={C.muted} style={[s.input, { marginVertical: 0, backgroundColor: '#fff' }]} />
      </ScrollView>
      <Pressable onPress={() => ok && onKeep({ text: text.trim(), sources: [], own: true, ...(sent ?? {}), ...(french.trim() ? { fr: french.trim() } : {}), ...(note.trim() ? { note: note.trim() } : {}) }, note.trim())} disabled={!ok}
        style={{ minHeight: 50, borderRadius: 12, backgroundColor: C.sandInk, alignItems: 'center', justifyContent: 'center', opacity: ok ? 1 : 0.45 }}>
        <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>{ok ? '+ Keep this meaning' : free ? 'Type the meaning' : 'Type the meaning and choose its sentence'}</Text>
      </Pressable>
    </Sheet>
  );
}
