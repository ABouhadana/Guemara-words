import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { C, EnglishHtml, FrToggle, HebrewSentence, Loading, s } from '../components/ui';
import {
  ALL_SOURCES, LEX_BY_N, LexDecision, LexDecisions, LexEvidence, LexInfo, LexSession, LexSources, PlacesSummary, Proposal, SourceName,
  badgeSource, badgeTone, getLexSession, lexEvidence, lexInfo, lexSources, loadDecisions, saveDecision, saveLexSession, sourceState,
} from '../lib/lexicon';
import { BadgeOpen, BadgePanel, LegendSheet, PlacesSheet, SrcBadge } from './LexPanels';
import { editorToken } from '../lib/corrections';
import { shortPhrase } from '../lib/shared';

type Pick = { kind: 'proposed' } | { kind: 'same'; i: number } | { kind: 'own' };

/** Verification of the Lexique, one word at a time (approved mockup, 2026-12-09). */
export default function LexReviewScreen({ onPause }: { onPause: () => void }) {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [sess, setSess] = useState<LexSession | null | undefined>(undefined);
  const [info, setInfo] = useState<Record<string, LexInfo> | null>(null);
  const [sources, setSources] = useState<Record<string, LexSources>>({});
  const [decisions, setDecisions] = useState<LexDecisions>({});
  const [evidence, setEvidence] = useState<Record<string, LexEvidence>>({});

  useEffect(() => {
    lexEvidence().then(setEvidence);
    editorToken().then(setToken);
    getLexSession().then(setSess);
    lexInfo().then(setInfo);
    lexSources().then(setSources);
    loadDecisions().then(setDecisions);
  }, []);

  if (token === undefined || sess === undefined || !info) return <Loading message="Loading the Lexique…" />;
  if (!token) return <Centered text="Editor mode is off on this device. Enter your GitHub token in Settings → Editor mode." />;
  if (!sess || !sess.ids.length) return <Centered text="No review list. Go back and build one." action="‹ Back" onAction={onPause} />;
  if (sess.idx >= sess.ids.length) {
    return <Centered text={`Done: all ${sess.ids.length} words of this list are reviewed.`} action="Back to the Verify home" onAction={async () => { await saveLexSession(null); onPause(); }} />;
  }
  const n = sess.ids[sess.idx];
  const go = async (idx: number) => {
    const next = { ...sess, idx: Math.max(0, Math.min(idx, sess.ids.length)) };
    setSess(next);
    await saveLexSession(next);
  };
  return (
    <WordReview
      key={n}
      n={n}
      pos={sess.idx}
      total={sess.ids.length}
      nextN={sess.ids[sess.idx + 1]}
      info={info[n]}
      src={sources[n]}
      ev={evidence[n]}
      decision={decisions[n]}
      token={token}
      onSaved={(d) => { setDecisions(d); go(sess.idx + 1); }}
      onPrev={() => go(sess.idx - 1)}
      onNext={() => go(sess.idx + 1)}
      onPause={onPause}
    />
  );
}

function Centered({ text, action, onAction }: { text: string; action?: string; onAction?: () => void }) {
  return (
    <View style={s.center}>
      <Text style={[s.body, { textAlign: 'center' }]}>{text}</Text>
      {!!action && (
        <Pressable onPress={onAction} style={[s.btn, { marginTop: 16, paddingHorizontal: 24 }]}>
          <Text style={s.btnText}>{action}</Text>
        </Pressable>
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

const label = { fontSize: 12, textTransform: 'uppercase' as const, letterSpacing: 0.6, color: C.muted };

function WordReview({ n, pos, total, nextN, info, src, ev, decision, token, onSaved, onPrev, onNext, onPause }: {
  n: number; pos: number; total: number; nextN?: number; info?: LexInfo; src?: LexSources; ev?: LexEvidence; decision?: LexDecision; token: string;
  onSaved: (d: LexDecisions) => void; onPrev: () => void; onNext: () => void; onPause: () => void;
}) {
  const w = LEX_BY_N.get(n)!;
  const state = sourceState(src);
  // a word decided before opens with that decision
  const initial: Pick = decision?.status === 'changed' && decision.from === 'own' ? { kind: 'own' }
    : decision?.status === 'changed' ? (() => { const i = src?.same.findIndex((p) => p.text === decision.meaning) ?? -1; return i >= 0 ? { kind: 'same', i } as Pick : { kind: 'own' } as Pick; })()
    : { kind: 'proposed' };
  const [pick, setPick] = useState<Pick>(initial);
  const [own, setOwn] = useState(decision?.from === 'own' ? decision.meaning ?? '' : '');
  const [kept, setKept] = useState<Set<number>>(() => new Set((src?.other ?? []).map((p, i) => (decision?.extras?.some((x) => x.text === p.text) ? i : -1)).filter((i) => i >= 0)));
  const [fr, setFr] = useState(false);
  const [ctx, setCtx] = useState(0);
  const [showCtx, setShowCtx] = useState(true);
  const [note, setNote] = useState(decision?.note ?? '');
  const [noteOpen, setNoteOpen] = useState(!!decision?.note);
  const [later, setLater] = useState(false);
  const [why, setWhy] = useState(decision?.why ?? '');
  const [panel, setPanel] = useState<number | null>(null); // index in src.other
  const [badgeOpen, setBadgeOpen] = useState<BadgeOpen | null>(null); // what a source says (tap on a badge)
  const [legend, setLegend] = useState(false);
  const [places, setPlaces] = useState<{ summary: PlacesSummary; kind: 'main' | 'alt' } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const contexts = info?.contexts ?? [];
  const c = contexts[ctx % Math.max(1, contexts.length)];
  const phrase = useMemo(() => (c ? shortPhrase(c.he, c.hlStart, c.hlEnd, 6, 22) : null), [c]);
  const agree = src?.agree ?? [];
  const notChecked = ALL_SOURCES.filter((x) => !(src?.checked ?? []).includes(x));
  const extras = [...kept].map((i) => src!.other[i]);
  const ownOk = pick.kind !== 'own' || own.trim().length > 0;

  const mainLabel = pick.kind === 'proposed' ? '✓ Confirm' : pick.kind === 'own' ? '✓ Save my meaning' : '✓ Use this meaning';
  const sub = `${extras.length ? `+ ${extras.length} extra meaning${extras.length > 1 ? 's' : ''} · ` : ''}${nextN ? `then next word: N° ${nextN}` : 'last word of the list'}`;

  const save = async (status: 'confirmed' | 'changed' | 'later') => {
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      const base = { checked: w.en, date: new Date().toISOString(), ...(note.trim() ? { note: note.trim() } : {}), ...(extras.length ? { extras } : {}) };
      let d: LexDecision;
      if (status === 'later') d = { ...base, status, ...(why.trim() ? { why: why.trim() } : {}) };
      else if (pick.kind === 'proposed') d = { ...base, status: 'confirmed' };
      else if (pick.kind === 'own') d = { ...base, status: 'changed', meaning: own.trim(), from: 'own' };
      else {
        const p = src!.same[pick.i];
        d = { ...base, status: 'changed', meaning: p.text, from: p.sources[0] };
      }
      onSaved(await saveDecision(token, n, d));
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  const tint = state === 'agree' ? { on: C.good, pale: C.goodPale, line: C.goodLine } : { on: C.accent, pale: C.accentPale, line: C.accentLine };
  const optionStyle = (on: boolean) => ({
    backgroundColor: on ? '#fff' : tint.pale, borderColor: on ? tint.on : tint.line, borderWidth: 2, borderRadius: 14,
    paddingVertical: 10, paddingHorizontal: 12, flexDirection: 'row' as const, gap: 10,
  });

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24, gap: 12 }} keyboardShouldPersistTaps="handled">
        {/* top line: pause, where we are, previous / next */}
        <View style={[s.row, { gap: 4 }]}>
          <Pressable onPress={onPause} accessibilityLabel="Pause and go to the Verify home" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: 10, borderRadius: 999, backgroundColor: C.accentSoft }}>
            <Text style={{ color: C.accent, fontSize: 14, fontWeight: '600' }}>❚❚ Pause</Text>
          </Pressable>
          <Text style={[s.muted, { flex: 1, textAlign: 'center', fontSize: 14 }]}>Série {String(w.series).padStart(2, '0')} · {pos + 1} / {total}</Text>
          <Pressable onPress={onPrev} disabled={pos === 0} accessibilityLabel="Previous word" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', opacity: pos === 0 ? 0.3 : 1 }}>
            <Text style={{ color: C.accent, fontSize: 24 }}>‹</Text>
          </Pressable>
          <Pressable onPress={onNext} accessibilityLabel="Next word" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.accent, fontSize: 24 }}>›</Text>
          </Pressable>
        </View>

        {/* the word, like the Learn card */}
        <View style={s.card}>
          <View style={[s.row, { justifyContent: 'space-between', marginBottom: -24, zIndex: 1 }]}>
            <Text style={[s.muted, { fontSize: 12 }]}>N° {n}{decision ? ` · ${decision.status === 'later' ? 'held for later' : 'reviewed'}` : ''}</Text>
            <FrToggle on={fr} onChange={setFr} />
          </View>
          <Text style={[s.word, { paddingHorizontal: 44 }]}>{w.he}</Text>
          {(src?.warnings ?? []).map((t, i) => (
            <View key={i} style={s.warnBox}><Text style={s.warnText}>⚠ {t}</Text></View>
          ))}
          {info?.vowels === 'differs' && !src?.warnings?.length && (
            <View style={s.warnBox}><Text style={s.warnText}>⚠ The vowels differ from Sefaria, which usually writes {info.sefariaForm}. The sentence below may be another word with the same letters.</Text></View>
          )}
          {!info?.contexts.length && (
            <View style={s.warnBox}><Text style={s.warnText}>⚠ This word was not found in the Bavli text (it may be a later term, or written differently).</Text></View>
          )}
          {!!c && (showCtx ? (
            <>
              <View style={[s.row, { justifyContent: 'space-between', marginTop: 12, marginBottom: 4 }]}>
                <Text style={label}>Sentence · {c.ref}</Text>
                <View style={[s.row, { gap: 6 }]}>
                  {contexts.length > 1 && <SmallBtn title="Another ›" onPress={() => setCtx(ctx + 1)} />}
                  <SmallBtn title="Hide ▴" onPress={() => setShowCtx(false)} />
                </View>
              </View>
              <View style={s.phraseBox}>
                <HebrewSentence text={c.he.slice(phrase!.start, phrase!.end)} start={c.hlStart - phrase!.start} end={c.hlEnd - phrase!.start} size={20} />
                <EnglishHtml html={c.enHtml} style={{ marginTop: 6 }} />
              </View>
              {!!ev?.places?.main && (
                <View style={[s.row, { justifyContent: 'space-between', gap: 8, marginTop: 10 }]}>
                  <Text style={[s.muted, { flex: 1, fontSize: 13, color: C.inkSoft }]}>Same meaning in <Text style={{ fontWeight: '700', color: C.ink }}>{ev.places.main.count} of {ev.places.sampled} places</Text> checked · {ev.places.main.tractates} tractate{ev.places.main.tractates > 1 ? 's' : ''}</Text>
                  <SmallBtn title="All places ›" onPress={() => setPlaces({ summary: ev.places!.main!, kind: 'main' })} />
                </View>
              )}
            </>
          ) : (
            <Pressable onPress={() => setShowCtx(true)} style={[s.ctxBtn, { marginTop: 14 }]}><Text style={s.ctxBtnText}>Show the sentence ▾</Text></Pressable>
          ))}
        </View>

        {/* main meaning: choose one */}
        <View style={{ backgroundColor: state === 'agree' ? C.goodSoft : C.accentSoft, borderRadius: 14, padding: 12, gap: 8 }}>
          <View style={[s.row, { justifyContent: 'space-between', gap: 8 }]}>
            <Text style={[label, { flex: 1, color: state === 'agree' ? C.goodInk : C.accent, fontWeight: '700' }]}>{state === 'agree' ? 'Main meaning · all sources agree' : src?.oneFamily && !src.same.length && !src.other.length ? 'Main meaning · one family only' : 'Main meaning · choose one'}</Text>
            {state !== 'none' && (
              <Pressable onPress={() => setLegend(true)} accessibilityLabel="What the badge colours mean" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, borderWidth: 1, borderColor: C.accent, backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 10, opacity: pressed ? 0.7 : 1 })}>
                <Text style={{ color: C.accent, fontSize: 13, fontWeight: '700' }}>ⓘ Badges</Text>
              </Pressable>
            )}
          </View>
          <Pressable onPress={() => setPick({ kind: 'proposed' })} style={optionStyle(pick.kind === 'proposed')}>
            <Radio on={pick.kind === 'proposed'} color={tint.on} />
            <View style={{ flex: 1, gap: 5 }}>
              {!!agree.length && (
                <View style={[s.row, { flexWrap: 'wrap', gap: 4 }]}>
                  {(src?.badges?.length ? src.badges : agree).flatMap((a) => {
                    const tone = badgeTone(a, 'agree');
                    const open = (source: SourceName | 'Aligner', badge: string, t = tone) => () => setBadgeOpen({ badge, source, tone: t, meaning: w.en });
                    const name = a.replace(/ ✓✓$/, '');
                    const out = [<SrcBadge key={a} name={name} tone={tone} onPress={open(badgeSource(a), name)} />];
                    // the aligner confirms our reading of Sefaria: its own badge
                    if (a.endsWith('✓✓')) out.push(<SrcBadge key={`${a}-al`} name="Aligner" tone="agree" onPress={open('Aligner', 'Aligner', 'agree')} />);
                    return out;
                  })}
                </View>
              )}
              <Text style={{ fontSize: 17, fontWeight: '700', color: pick.kind === 'proposed' ? C.ink : C.inkSoft }}>{w.en}</Text>
              {src?.share != null && <Text style={[s.muted, { fontSize: 12 }]}>This meaning in {Math.round(src.share * 100)}% of the places sampled</Text>}
              {fr && <Text style={{ fontSize: 15, color: C.accent, fontStyle: 'italic' }}>{w.fr}</Text>}
            </View>
          </Pressable>
          {(src?.same ?? []).map((p, i) => {
            const on = pick.kind === 'same' && pick.i === i;
            return (
              <Pressable key={i} onPress={() => setPick({ kind: 'same', i })} style={optionStyle(on)}>
                <Radio on={on} color={C.accent} />
                <View style={{ flex: 1, gap: 5 }}>
                  <View style={[s.row, { flexWrap: 'wrap', gap: 4 }]}>{(p.badges?.length ? p.badges : p.sources).map((x) => <SrcBadge key={x} name={x} tone="differ" onPress={() => setBadgeOpen({ badge: x, source: badgeSource(x), tone: 'differ', meaning: p.text, sameText: p.text })} />)}</View>
                  <Text style={{ fontSize: 17, fontWeight: '700', color: on ? C.ink : C.inkSoft }}>{p.text}</Text>
                  {!!p.srcText && <Text style={[s.muted, { fontSize: 12 }]}>“{p.srcText}”</Text>}
                </View>
              </Pressable>
            );
          })}
          <View style={{ backgroundColor: pick.kind === 'own' ? '#fff' : tint.pale, borderColor: pick.kind === 'own' ? tint.on : tint.line, borderWidth: 2, borderRadius: 14, padding: 10, gap: 4 }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: C.ink }}>{state === 'agree' ? 'Not right? Type your own meaning' : 'None of these? Type your own meaning'}</Text>
            <TextInput
              value={own}
              onChangeText={setOwn}
              onFocus={() => setPick({ kind: 'own' })}
              placeholder="Meaning in English"
              placeholderTextColor={C.muted}
              style={[s.input, { marginVertical: 0, paddingVertical: 10 }]}
            />
          </View>
          {state === 'none' && (
            <Text style={[s.muted, { fontSize: 13 }]}>Sources not compared yet: {notChecked.join(', ')}.</Text>
          )}
          {state !== 'none' && !!notChecked.length && <Text style={[s.muted, { fontSize: 13 }]}>Not checked: {notChecked.join(', ')}.</Text>}
        </View>

        {/* alternate meanings: keep any */}
        {!!src?.other.length && (
          <View style={{ backgroundColor: C.sand, borderRadius: 14, padding: 12, gap: 8 }}>
            <Text style={[label, { color: C.sandInk, fontWeight: '700' }]}>Alternate meanings · keep any</Text>
            {src.other.map((p, i) => {
              const on = kept.has(i);
              const toggle = () => setKept((k) => { const x = new Set(k); if (x.has(i)) x.delete(i); else x.add(i); return x; });
              return (
                <Pressable key={i} onPress={toggle} style={{ backgroundColor: on ? '#fff' : C.sandPale, borderColor: on ? C.sandInk : C.sandLine, borderWidth: 2, borderRadius: 14, padding: 10, flexDirection: 'row', gap: 10 }}>
                  <Radio on={on} color={C.sandInk} />
                  <View style={{ flex: 1, gap: 5 }}>
                    <View style={[s.row, { flexWrap: 'wrap', gap: 6 }]}>
                      {(p.badges?.length ? p.badges : p.sources).map((x) => <SrcBadge key={x} name={x} tone="alt" />)}
                      {!!p.ref && (
                        <Pressable onPress={() => setPanel(i)} hitSlop={6}><Text style={{ color: C.accent, fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' }}>{p.ref}</Text></Pressable>
                      )}
                      {!p.ref && !!p.detail && <Text style={[s.muted, { fontSize: 12 }]}>{p.detail}</Text>}
                    </View>
                    <Text style={{ fontSize: 17, fontWeight: '700', color: on ? C.ink : C.inkSoft }}>{p.text}</Text>
                    {p.share != null && <Text style={[s.muted, { fontSize: 12 }]}>{Math.round(p.share * 100)}% of places</Text>}
                    {!!ev?.places?.alt[p.text] && (
                      <Pressable onPress={() => setPlaces({ summary: ev.places!.alt[p.text], kind: 'alt' })} style={({ pressed }) => ({ alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center', borderWidth: 1, borderColor: C.sandInk, backgroundColor: '#fff', borderRadius: 8, paddingHorizontal: 10, opacity: pressed ? 0.7 : 1 })}>
                        <Text style={{ color: C.sandInk, fontSize: 13, fontWeight: '600' }}>{ev.places.alt[p.text].count} place{ev.places.alt[p.text].count > 1 ? 's' : ''} ›</Text>
                      </Pressable>
                    )}
                  </View>
                  <Text style={{ alignSelf: 'center', borderRadius: 8, overflow: 'hidden', paddingHorizontal: 10, paddingVertical: 4, fontSize: 12, fontWeight: '700', backgroundColor: on ? C.sandInk : C.sand, color: on ? '#fff' : C.sandInk }}>{on ? '✓ Kept' : '+ Keep'}</Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {/* note */}
        {noteOpen ? (
          <View style={[s.card, { marginBottom: 0, padding: 12, gap: 4 }]}>
            <View style={[s.row, { justifyContent: 'space-between' }]}><Text style={label}>Note</Text><Text style={[s.muted, { fontSize: 12 }]}>shown as ⓘ on the card</Text></View>
            <TextInput value={note} onChangeText={setNote} multiline placeholder="Anything worth remembering about this word" placeholderTextColor={C.muted} style={[s.input, { marginVertical: 0, minHeight: 64, textAlignVertical: 'top' }]} />
          </View>
        ) : (
          <Pressable onPress={() => setNoteOpen(true)} style={{ alignSelf: 'flex-start', borderWidth: 1, borderStyle: 'dashed', borderColor: '#B9B2A3', borderRadius: 10, paddingHorizontal: 12, minHeight: 40, justifyContent: 'center' }}>
            <Text style={{ color: C.inkSoft, fontSize: 14, fontWeight: '600' }}>✎ Add a note</Text>
          </Pressable>
        )}
        {!!err && <Text style={{ color: C.bad }}>{err}</Text>}
      </ScrollView>

      {/* bottom bar */}
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 18, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.bg }}>
        <Pressable onPress={() => setLater(true)} disabled={busy} style={{ flex: 1, minHeight: 56, borderRadius: 12, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: C.accent, fontSize: 16, fontWeight: '600' }}>Later</Text>
        </Pressable>
        <Pressable onPress={() => save(pick.kind === 'proposed' ? 'confirmed' : 'changed')} disabled={busy || !ownOk}
          style={({ pressed }) => ({ flex: 2.4, minHeight: 56, borderRadius: 12, backgroundColor: C.good, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, opacity: busy || !ownOk || pressed ? 0.6 : 1 })}>
          <View>
            <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>{busy ? 'Saving…' : mainLabel}</Text>
            <Text style={{ color: '#fff', fontSize: 12, opacity: 0.9 }}>{sub}</Text>
          </View>
          <Text style={{ color: '#fff', fontSize: 22, fontWeight: '700' }}>→</Text>
        </Pressable>
      </View>

      {/* later: why? */}
      <Modal visible={later} transparent animationType="slide" onRequestClose={() => setLater(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(31,36,48,0.45)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: '#fff', borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 16, paddingBottom: 28, gap: 10 }}>
            <Text style={{ fontSize: 19, fontWeight: '700', color: C.ink }}>Leave for later</Text>
            <Text style={label}>Why? (optional)</Text>
            <TextInput value={why} onChangeText={setWhy} placeholder="e.g. ask the expert, check ArtScroll elsewhere" placeholderTextColor={C.muted} style={[s.input, { marginVertical: 0 }]} />
            <View style={[s.row, { gap: 8 }]}>
              <Pressable onPress={() => setLater(false)} style={{ flex: 1, minHeight: 50, borderRadius: 12, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: C.accent, fontSize: 16, fontWeight: '600' }}>Cancel</Text>
              </Pressable>
              <Pressable onPress={() => { setLater(false); save('later'); }} style={{ flex: 2, minHeight: 50, borderRadius: 12, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: '#fff', fontSize: 16, fontWeight: '600' }}>Save for later ›</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {badgeOpen && <BadgePanel open={badgeOpen} ev={ev} word={w.he.replace(/[?!]/g, '')} onClose={() => setBadgeOpen(null)} />}
      {legend && <LegendSheet onClose={() => setLegend(false)} />}
      {places && <PlacesSheet n={n} summary={places.summary} kind={places.kind} hereRef={ev?.main.ref} onClose={() => setPlaces(null)} />}

      {/* another passage of an alternate meaning */}
      {panel != null && src?.other[panel] && (
        <SourcePanel p={src.other[panel]} kept={kept.has(panel)} onClose={() => setPanel(null)}
          onKeep={() => { setKept((k) => new Set(k).add(panel)); setPanel(null); }} />
      )}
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

/** The passage where a source gives an alternate meaning. */
function SourcePanel({ p, kept, onClose, onKeep }: { p: Proposal; kept: boolean; onClose: () => void; onKeep: () => void }) {
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(31,36,48,0.45)', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: C.bg, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 16, paddingBottom: 28, gap: 10, maxHeight: '88%' }}>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <View style={[s.row, { gap: 6 }]}>{p.sources.map((x: SourceName) => <SrcBadge key={x} name={x} tone="alt" />)}<Text style={{ fontSize: 19, fontWeight: '700', color: C.ink }}>{p.ref}</Text></View>
            <Pressable onPress={onClose} accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 22, color: C.muted }}>✕</Text></Pressable>
          </View>
          <ScrollView style={s.card}>
            {!!p.he && (
              <>
                <Text style={label}>Sentence · {p.ref}</Text>
                <View style={[s.phraseBox, { marginTop: 4 }]}>
                  <HebrewSentence text={p.he} start={p.hlStart} end={p.hlEnd} size={20} />
                  {!!p.enHtml && <EnglishHtml html={p.enHtml} style={{ marginTop: 6 }} />}
                </View>
              </>
            )}
            <Text style={[label, { marginTop: p.he ? 12 : 0 }]}>{p.sources.join(' · ')} here</Text>
            <Text style={[s.meaningMain, { marginTop: 4 }]}>{p.text}</Text>
            {!!p.srcText && <Text style={[s.body, { marginTop: 8 }]}>{p.srcText}</Text>}
            {!!p.detail && <Text style={[s.muted, { marginTop: 8, fontSize: 13 }]}>{p.detail}</Text>}
          </ScrollView>
          <View style={[s.row, { gap: 8 }]}>
            <Pressable onPress={onClose} style={{ flex: 1, minHeight: 50, borderRadius: 12, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: C.accent, fontSize: 16, fontWeight: '600' }}>Back</Text>
            </Pressable>
            <Pressable onPress={onKeep} style={{ flex: 1.6, minHeight: 50, borderRadius: 12, backgroundColor: C.sandInk, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>{kept ? '✓ Kept' : '+ Keep this meaning'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}
