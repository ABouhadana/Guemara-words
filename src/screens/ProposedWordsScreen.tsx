// "Proposed words": expressions that have no card yet; the reviewer says which ones should have one (approved by the owner, 2026-12-29).
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { C, Loading, s } from '../components/ui';
import { SaveLine } from '../components/SaveLine';
import { Literal } from '../components/QuestionBox';
import type { ProposedWord } from '../lib/general';
import { flush, setAnswer, useAnswers } from '../lib/useAnswers';

export const OTHER = '_other'; // the words he writes himself
const GROUPS: [0 | 1, string, string][] = [
  [1, 'We propose a card', 'The words alone do not give the meaning.'],
  [0, 'We propose no card', 'The meaning is easy to understand from the words.'],
];

export default function ProposedWordsScreen({ onDone }: { onDone: () => void }) {
  const { words, answers, ready, error } = useAnswers();
  useEffect(() => () => { flush(); }, []);
  if (!ready) return <Loading message="Loading the words…" />;
  if (!words) return <View style={s.center}><Text style={[s.body, { textAlign: 'center' }]}>{error}</Text></View>;
  const n = words.filter((w) => answers.words[w.id]?.choice).length;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={{ fontSize: 24, fontWeight: '700', color: C.ink }}>Proposed words</Text>
        <ProposedWordsList />
      </ScrollView>
      <View style={{ paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.bg }}>
        <Pressable onPress={onDone} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#2C8558', opacity: pressed ? 0.6 : 1 })}>
          <Text style={{ fontSize: 16, fontWeight: '700', color: '#fff' }}>{n === words.length ? '✓ Done' : 'Back to the main page'}</Text>
          <Text style={{ fontSize: 13, color: '#fff' }}>{n} of {words.length} answered</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** The expressions with their choice: on its own screen, and as a tab of "Cards to review". */
export function ProposedWordsList() {
  const { words, answers, error, state } = useAnswers();
  const [example, setExample] = useState<Record<string, boolean>>({});
  if (!words) return null;
  const A = answers.words;
  const n = words.filter((w) => A[w.id]?.choice).length;
  const set = (w: ProposedWord, v: 0 | 1) => {
    const c = v ? 'card' : 'no';
    setAnswer('words', w.id, { choice: A[w.id]?.choice === c ? null : c, text: w.en });
  };
  return (
    <View style={{ gap: 10 }}>
      <Text style={p.text}>These expressions have no card yet. Choose which ones should have a card.</Text>
      <View style={p.note}>
        <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: '700', color: C.ink }}>What happens after you approve a word</Text>
        <Text style={{ fontSize: 14, lineHeight: 20, color: C.inkSoft }}>It first goes through our validation process. Then you find it in “Cards to review”, as a “New card”, and you check it there.</Text>
      </View>
      <SaveLine state={state} error={error} />
      <Text style={[p.text, { fontWeight: '700' }]}>{n} of {words.length} answered</Text>
      {n < words.length && (
        <Pressable onPress={() => words.forEach((w) => { if (!A[w.id]?.choice) set(w, w.p); })} accessibilityRole="button" style={({ pressed }) => [p.btn, { minHeight: 46 }, pressed && { opacity: 0.6 }]}>
          <Text style={p.btnText}>Accept our proposals for all the others</Text>
        </Pressable>
      )}
      {GROUPS.map(([k, title, why]) => {
        const list = words.filter((w) => w.p === k);
        return (
          <View key={k} style={{ gap: 10 }}>
            <View>
              <Text accessibilityRole="header" style={p.h}>{title} · {list.length}</Text>
              <Text style={[p.text, { color: C.inkSoft }]}>{why}</Text>
            </View>
            {list.map((w) => {
              const c = A[w.id]?.choice;
              const on = !!example[w.id];
              return (
                <View key={w.id} style={[p.card, !!c && { backgroundColor: '#F0F8F3', borderColor: C.goodLine }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                    <Text style={{ flex: 1, fontSize: 16, lineHeight: 22, fontWeight: '700', color: C.ink }}>{w.en}</Text>
                    <Text style={{ fontSize: 23, lineHeight: 32, color: C.ink, writingDirection: 'rtl' }}>{w.he}</Text>
                  </View>
                  <Text style={{ fontSize: 14, lineHeight: 20, color: C.muted }}>Word for word: “{w.lit}” · about {w.n} places</Text>
                  <Pressable onPress={() => setExample({ ...example, [w.id]: !on })} accessibilityRole="button" accessibilityState={{ expanded: on }} style={{ alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center' }}>
                    <Text style={{ fontSize: 15, fontWeight: '600', color: '#1F7A4C' }}>Example {on ? '▴' : '▾'}</Text>
                  </Pressable>
                  {on && (
                    <View style={{ borderLeftWidth: 3, borderLeftColor: '#1F7A4C', paddingLeft: 10, marginBottom: 8, gap: 4 }}>
                      <Text style={{ fontSize: 13, color: C.muted }}>{w.ref}</Text>
                      <Text style={{ fontSize: 20, lineHeight: 34, color: C.ink, writingDirection: 'rtl', textAlign: 'right' }}>{w.h[0]}<Text style={s.hl}>{w.h[1]}</Text>{w.h[2]}</Text>
                      <Text style={p.text}><Literal t={w.e[0]} b={w.b} /><Text style={s.hl}>{w.e[1]}</Text><Literal t={w.e[2]} b={w.b} at={w.e[0].length + w.e[1].length} /></Text>
                    </View>
                  )}
                  <View accessibilityRole="radiogroup" accessibilityLabel={w.en} style={{ flexDirection: 'row', gap: 8 }}>
                    {([[1, 'card', 'Make a card'], [0, 'no', 'No card']] as const).map(([v, id, label]) => {
                      const sel = c === id;
                      return (
                        <Pressable key={id} onPress={() => set(w, v)} accessibilityRole="radio" accessibilityState={{ checked: sel }} style={[p.btn, { flex: 1 }, sel && { backgroundColor: C.accent }]}>
                          <Text style={[p.btnText, sel && { color: '#fff' }]}>{label}</Text>
                          {w.p === v && <Text style={{ fontSize: 12, color: sel ? '#fff' : C.accent, marginTop: 2 }}>our proposal</Text>}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </View>
        );
      })}
      <Text accessibilityRole="header" style={p.h}>Another word?</Text>
      <TextInput value={A[OTHER]?.comment ?? ''} onChangeText={(v) => setAnswer('words', OTHER, { comment: v })} multiline accessibilityLabel="Another word you want" placeholder="Write any other word or expression that should have a card" placeholderTextColor={C.muted} style={p.area} />
    </View>
  );
}

const p = StyleSheet.create({
  text: { fontSize: 15, lineHeight: 21.75, color: C.ink },
  h: { fontSize: 16, lineHeight: 23, fontWeight: '700', color: C.accent, marginTop: 6 },
  note: { backgroundColor: '#EEF1F8', borderLeftWidth: 3, borderLeftColor: C.accent, borderTopRightRadius: 8, borderBottomRightRadius: 8, paddingVertical: 8, paddingHorizontal: 10 },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 12 },
  btn: { minHeight: 52, borderWidth: 1, borderColor: C.accent, borderRadius: 10, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  btnText: { fontSize: 15, fontWeight: '600', color: C.accent, textAlign: 'center' },
  area: { minHeight: 64, fontSize: 16, borderWidth: 1, borderColor: '#C9C3B4', borderRadius: 10, padding: 10, backgroundColor: '#fff', color: C.ink, textAlignVertical: 'top' },
});
