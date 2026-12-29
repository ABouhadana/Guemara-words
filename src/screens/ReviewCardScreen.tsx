// One card of "Cards to review". The top bar and the end of the card are final; the card itself is being built (2026-12-29).
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { C, Loading } from '../components/ui';
import { SaveLine } from '../components/SaveLine';
import { doneOf, doubtOf, flushCards, nameOf, noteOf, setCard, step, useCards } from '../lib/cards';

export default function ReviewCardScreen({ onPause }: { onPause: () => void }) {
  const st = useCards();
  const q = st.queue;
  const c = q ? st.list?.find((x) => x.n === q.ids[q.at]) : undefined;
  const [asking, setAsking] = useState(false);
  useEffect(() => () => { flushCards(); }, []);
  useEffect(() => { setAsking(false); if (q && !c) onPause(); }, [q, c, onPause]); // after the last card: back to the list
  if (!q || !c) return <Loading message="Loading the card…" />;
  const done = doneOf(c, st.answers);
  const end = (x: 'confirmed' | 'notkept') => { setCard(c.n, { done: x }, true); step(1); };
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
      <ScrollView key={c.n} contentContainerStyle={{ padding: 16, paddingTop: 6, gap: 12 }} keyboardShouldPersistTaps="handled">
        {!!q.label && <Text style={{ fontSize: 14, color: C.inkSoft }}>Only: {q.label}</Text>}
        <SaveLine state={st.state} error={st.error} />
        <Text accessibilityRole="header" style={{ fontSize: 24, fontWeight: '700', color: C.ink }}>{nameOf(c)}</Text>
        <View style={v.box}>
          <Text style={{ fontSize: 34, lineHeight: 46, textAlign: 'center', color: C.ink, writingDirection: 'rtl' }}>{c.he}</Text>
          <Text style={{ fontSize: 17, fontWeight: '700', textAlign: 'center', color: C.ink }}>{c.en}</Text>
        </View>
        {st.test && <View style={v.todo}><Text style={{ fontSize: 14, lineHeight: 20, color: '#7A4A00' }}><Text style={{ fontWeight: '700' }}>For Alexandre: the review card opens here.</Text> It is the next screen to build. The doubt, the note and the buttons below already work.</Text></View>}
        <View style={[v.box, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}>
          <Text style={v.b}>⚑ Doubt</Text>
          <Switch value={doubtOf(c, st.answers)} onValueChange={(x) => setCard(c.n, { doubt: x })} accessibilityLabel="Doubt" trackColor={{ true: C.accent, false: '#D3D3D3' }} thumbColor="#fff" />
        </View>
        <View style={[v.box, { gap: 6 }]}>
          <Text style={v.b}>✎ Note for the card</Text>
          <TextInput value={noteOf(c, st.answers)} onChangeText={(x) => setCard(c.n, { note: x })} multiline accessibilityLabel="Note for the card" placeholder="Private, reviewers only" placeholderTextColor={C.muted} style={v.area} />
        </View>
        {c.kind === 'new' && (done === 'notkept' ? (
          <View style={v.box}><Text style={{ fontSize: 15, color: C.ink }}>You chose not to keep this card. Students will not see it.</Text>
            <Pressable onPress={() => setCard(c.n, { done: null })} accessibilityRole="button" style={v.link}><Text style={v.linkText}>Undo</Text></Pressable></View>
        ) : asking ? (
          <View style={[v.box, { gap: 10 }]}>
            <Text style={v.b}>Do not keep this card?</Text>
            <Text style={{ fontSize: 15, lineHeight: 21, color: C.ink }}>Students will not see it. Nothing is deleted. You can write the reason in the note above.</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable onPress={() => setAsking(false)} accessibilityRole="button" style={v.white}><Text style={v.linkText}>Cancel</Text></Pressable>
              <Pressable onPress={() => end('notkept')} accessibilityRole="button" style={[v.white, { backgroundColor: C.accent }]}><Text style={[v.linkText, { color: '#fff' }]}>Do not keep</Text></Pressable>
            </View>
          </View>
        ) : (
          <Pressable onPress={() => setAsking(true)} accessibilityRole="button" style={[v.white, { flex: undefined, alignSelf: 'flex-start', borderColor: '#C9C3B4' }]}><Text style={{ fontSize: 14, fontWeight: '600', color: '#5A5E69' }}>Do not keep this card</Text></Pressable>
        ))}
      </ScrollView>
      <View style={v.bar}>
        {done === 'confirmed' && <Text style={{ fontSize: 14, fontWeight: '600', color: C.goodInk, textAlign: 'center', marginBottom: 6 }}>✓ Confirmed</Text>}
        <Pressable onPress={() => (done === 'notkept' ? step(1) : end('confirmed'))} accessibilityRole="button" style={({ pressed }) => [v.ok, pressed && { opacity: 0.6 }]}><Text style={{ fontSize: 16, fontWeight: '700', color: '#fff' }}>{done === 'notkept' ? 'Next card' : '✓ Confirm'}</Text></Pressable>
      </View>
    </View>
  );
}

const v = StyleSheet.create({
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 4 },
  pause: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, backgroundColor: C.accentSoft },
  arrow: { width: 44, height: 44, borderWidth: 1, borderColor: C.accent, borderRadius: 999, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  arrowText: { fontSize: 24, lineHeight: 28, color: C.accent },
  box: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 12 },
  b: { fontSize: 15, fontWeight: '700', color: C.ink },
  todo: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#B26A00', borderRadius: 10, padding: 10, backgroundColor: '#FFF8EA' },
  area: { minHeight: 60, fontSize: 16, borderWidth: 1, borderColor: '#C9C3B4', borderRadius: 8, padding: 8, backgroundColor: '#fff', color: C.ink, textAlignVertical: 'top' },
  white: { flex: 1, minHeight: 44, borderWidth: 1, borderColor: C.accent, borderRadius: 8, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  link: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: 14, fontWeight: '600', color: C.accent },
  bar: { paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.bg },
  ok: { minHeight: 52, borderRadius: 12, backgroundColor: '#2C8558', alignItems: 'center', justifyContent: 'center' },
});
