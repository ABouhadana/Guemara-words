// One card of "Cards to review": the top bar, the review card, and the end of the card (doubt, note, "Do not keep this card").
import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { LEX_BY_N } from '../lib/lexicon';
import { C, Loading } from '../components/ui';
import { SaveLine } from '../components/SaveLine';
import ReviewCard from './ReviewCard';
import LookCard from './LookCard';
import { bringNext, doneOf, doubtOf, flushCards, isPhrase, nameOf, noteOf, setCard, step, useCards } from '../lib/cards';

export default function ReviewCardScreen({ onPause, onGeneral }: { onPause: () => void; onGeneral: () => void }) {
  const st = useCards();
  const q = st.queue;
  const c = q ? st.list?.find((x) => x.n === q.ids[q.at]) : undefined;
  const [asking, setAsking] = useState(false);
  const [other, setOther] = useState<string[]>([]); // cards opened from this one, only to look at
  useEffect(() => () => { flushCards(); }, []);
  useEffect(() => { setAsking(false); setOther([]); if (q && !c) onPause(); }, [q, c, onPause]); // after the last card: back to the list
  if (!q || !c) return <Loading message="Loading the card…" />;
  const done = doneOf(c, st.answers);
  const end = (x: 'notkept') => { setCard(c.n, { done: x }, true); step(1); };
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={v.nav}>
        <Pressable onPress={onPause} accessibilityRole="button" accessibilityLabel="Pause and go back to the list" style={v.pause}><Text style={{ fontSize: 14, fontWeight: '600', color: C.accent }}>❚❚ Pause</Text></Pressable>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Pressable onPress={() => step(-1)} disabled={!q.at} accessibilityRole="button" accessibilityLabel="Previous card" style={[v.arrow, !q.at && { borderColor: '#D8D2C3' }]}><Text style={[v.arrowText, !q.at && { color: '#B9B4A6' }]}>‹</Text></Pressable>
          <Text style={{ minWidth: 64, textAlign: 'center', fontSize: 14, fontWeight: '600', color: C.inkSoft }}>{q.at + 1} / {q.ids.length}</Text>
          <Pressable onPress={() => step(1, true)} accessibilityRole="button" accessibilityLabel="Next card" style={v.arrow}><Text style={v.arrowText}>›</Text></Pressable>
        </View>
      </View>
      <ReviewCard key={c.n} row={c} answer={st.answers[c.n]} notkept={done === 'notkept'} reviewed={done === 'confirmed' ? '✓ Confirmed' : ''}
        onNext={() => step(1)} onOpen={(n) => setOther([n])} onGeneral={() => { flushCards(); onGeneral(); }}
        onConfirm={(final, edit) => { setCard(c.n, { done: 'confirmed', final }, true); const next = Object.entries(edit.links ?? {}).filter(([, x]) => x === 'edit').map(([n]) => n); next.reverse().forEach(bringNext); step(1); }}
        top={<>
          {!!q.label && <Text style={{ fontSize: 14, color: C.inkSoft }}>Only: {q.label}</Text>}
          <SaveLine state={st.state} error={st.error} />
          <Text accessibilityRole="header" style={{ fontSize: 24, fontWeight: '700', color: C.ink }}>{nameOf(c)}</Text>
          {!!c.back && !done && <View accessibilityRole="alert" style={v.back}><Text style={{ fontSize: 15, lineHeight: 21, color: C.ink }}><Text style={{ fontWeight: '700' }}>Why this card comes back to you: </Text>{c.back}</Text></View>}
          {isPhrase(c) && !done && st.answers[c.n]?.phrase !== 'keep' && (
            <View style={v.back}>
              <Text style={{ fontSize: 15, lineHeight: 21, fontWeight: '700', color: C.ink }}>This card is a phrase of several words.</Text>
              <Text style={{ fontSize: 15, lineHeight: 21, color: C.ink }}>Do you want to remove it?</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                <Pressable onPress={() => setCard(c.n, { phrase: 'keep' })} accessibilityRole="button" style={v.white}><Text style={v.linkText}>Keep the card</Text></Pressable>
                <Pressable onPress={() => setAsking(true)} accessibilityRole="button" style={[v.white, { backgroundColor: C.accent }]}><Text style={[v.linkText, { color: '#fff' }]}>Remove it</Text></Pressable>
              </View>
              {asking && <Text style={{ fontSize: 14, lineHeight: 20, color: C.ink }}>Please confirm at the bottom of the card.</Text>}
            </View>
          )}
          {!!c.example && <View style={v.todo}><Text style={{ fontSize: 14, lineHeight: 20, color: '#7A4A00' }}><Text style={{ fontWeight: '700' }}>For Alexandre: an example, not a result.</Text> This card did not go through the new process yet. It is here only to show this kind of question.</Text></View>}
        </>}
        after={<>
        <View style={[v.box, { gap: 6 }]}><View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={v.b}>⚑ Doubt</Text>
          <Switch value={doubtOf(c, st.answers)} onValueChange={(x) => setCard(c.n, { doubt: x })} accessibilityLabel="Doubt" trackColor={{ true: C.accent, false: '#D3D3D3' }} thumbColor="#fff" />
        </View>
          {doubtOf(c, st.answers) && <TextInput value={st.answers[c.n]?.doubtWhy ?? ''} onChangeText={(x) => setCard(c.n, { doubtWhy: x })} multiline accessibilityLabel="What is the doubt?" placeholder="What is the doubt? (you may leave it empty)" placeholderTextColor={C.muted} style={v.area} />}
        </View>
        <View style={[v.box, { gap: 6 }]}>
          <Text style={v.b}>✎ Note for the card</Text>
          <TextInput value={noteOf(c, st.answers)} onChangeText={(x) => setCard(c.n, { note: x })} multiline accessibilityLabel="Note for the card" placeholder="Private, reviewers only" placeholderTextColor={C.muted} style={v.area} />
        </View>
        {(done === 'notkept' ? (
          <View style={v.box}><Text style={{ fontSize: 15, color: C.ink }}>You removed this card. Students will not see it.</Text>
            <Pressable onPress={() => setCard(c.n, { done: null })} accessibilityRole="button" style={v.link}><Text style={v.linkText}>Undo</Text></Pressable></View>
        ) : asking ? (
          <View style={[v.box, { gap: 10 }]}>
            <Text style={v.b}>Remove this card?</Text>
            <Text style={{ fontSize: 15, lineHeight: 21, color: C.ink }}>Students will not see it. Nothing is deleted. You can write the reason in the note above.</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable onPress={() => setAsking(false)} accessibilityRole="button" style={v.white}><Text style={v.linkText}>Cancel</Text></Pressable>
              <Pressable onPress={() => end('notkept')} accessibilityRole="button" style={[v.white, { backgroundColor: C.accent }]}><Text style={[v.linkText, { color: '#fff' }]}>Remove</Text></Pressable>
            </View>
          </View>
        ) : (
          <Pressable onPress={() => setAsking(true)} accessibilityRole="button" style={[v.white, { flex: undefined, alignSelf: 'flex-start', borderColor: '#C9C3B4' }]}><Text style={{ fontSize: 14, fontWeight: '600', color: '#5A5E69' }}>🗑 Remove this card</Text></Pressable>
        ))}
        </>} />
      {other.length > 0 && <OtherCard key={other.join()} n={other[other.length - 1]} back={other.length > 1 ? `card ${other[other.length - 2]}` : nameOf(c).replace(/^./, (x) => x.toLowerCase())} onBack={() => setOther(other.slice(0, -1))} onOpen={(n) => setOther([...other, n])} />}
    </View>
  );
}

/** Another card, opened from a link ("Open card 283 ›"): the whole card, only to look at. */
export function OtherCard({ n, back, onBack, onOpen }: { n: string; back: string; onBack: () => void; onOpen: (n: string) => void }) {
  const st = useCards();
  const w = LEX_BY_N.get(Number(n));
  const row = st.list?.find((x) => x.n === n) ?? { n, he: w?.he ?? '', en: '' };
  return (
    <Modal visible animationType="slide" onRequestClose={onBack}>
      <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center' }}>
        <View style={{ flex: 1, width: '100%', maxWidth: 560 }}>
          <View style={[v.nav, { justifyContent: 'flex-start', paddingTop: 10 }]}><Pressable onPress={onBack} accessibilityRole="button" style={v.pause}><Text style={{ fontSize: 14, fontWeight: '600', color: C.accent }}>‹ Back to {back}</Text></Pressable></View>
          {!row.processed ? <LookCard row={row} /> : <ReviewCard row={row} answer={st.answers[n]} readOnly onConfirm={() => undefined} onNext={() => undefined} onGeneral={() => undefined} onOpen={onOpen}
            top={<><Text accessibilityRole="header" style={{ fontSize: 24, fontWeight: '700', color: C.ink }}>{nameOf(row)}</Text>{row.hold ? <View style={{ backgroundColor: '#ECE7DC', borderRadius: 12, padding: 12, gap: 4 }}><Text style={v.b}>🔒 Not ready yet · only to look at</Text><Text style={{ fontSize: 15, lineHeight: 21, color: C.ink }}>{row.hold} Nothing can be answered or confirmed here. You will review this card when it is ready.</Text></View> : <Text style={{ fontSize: 14, color: C.muted }}>Only to look at: nothing changes here.{row.processed && !row.example ? "" : " This card did not go through the new check yet."}</Text>}</>} />}
        </View>
      </View>
    </Modal>
  );
}

const v = StyleSheet.create({
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 4 },
  pause: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: C.accentSoft },
  arrow: { width: 44, height: 44, borderWidth: 1, borderColor: C.accent, borderRadius: 999, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  arrowText: { fontSize: 24, lineHeight: 28, color: C.accent },
  box: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 12 },
  b: { fontSize: 15, fontWeight: '700', color: C.ink },
  back: { borderWidth: 1.5, borderColor: '#D9A441', borderRadius: 10, padding: 10, backgroundColor: '#FFF8EA', gap: 4 },
  todo: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#B26A00', borderRadius: 10, padding: 10, backgroundColor: '#FFF8EA' },
  area: { minHeight: 60, fontSize: 16, borderWidth: 1, borderColor: '#C9C3B4', borderRadius: 8, padding: 8, backgroundColor: '#fff', color: C.ink, textAlignVertical: 'top' },
  white: { flex: 1, minHeight: 44, borderWidth: 1, borderColor: C.accent, borderRadius: 8, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  link: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: 14, fontWeight: '600', color: C.accent },
  bar: { paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.bg },
  ok: { minHeight: 52, borderRadius: 12, backgroundColor: '#2C8558', alignItems: 'center', justifyContent: 'center' },
});
