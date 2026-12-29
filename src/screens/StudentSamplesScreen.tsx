// The owner's test copy only: the student's card on the examples of the 18 changes, and on the cards of the test.
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { C, Loading, s } from '../components/ui';
import { WordCard, cardByNumber } from '../components/StudentCard';
import { newCards, sampleCard } from '../lib/studentCards';
import { lexInfo, studentEntry } from '../lib/lexicon';
import type { WordEntry } from '../lib/words';

const SHOW: [string, string][] = [
  ['290', 'Another spelling, other meanings, ⓘ'], ['372', 'A linked word'], ['480', 'The Hebrew word, behind ⓘ'], ['344', 'Rashi and Tosafot, behind ⓘ'], ['273', 'On a daf: one meaning'], ['6', 'An abbreviation'],
  ['496', 'An expression, behind ⓘ'], ['460', 'A name, behind ⓘ'], ['w001', 'A note, behind ⓘ'], ['33', 'A meaning set by the Rav'], ['daf', 'A daf word, not reviewed yet'], ['old', 'An old daf word: French not checked'],
];
type Row = { id: string; e: WordEntry; text: string; sample: boolean };
let at: number | null = null;

export default function StudentSamplesScreen({ onBack }: { onBack: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [k, setK] = useState<number | null>(at);
  at = k;
  useEffect(() => {
    (async () => {
      await lexInfo();
      const a = SHOW.map(([n, text]) => { const c = sampleCard(n); return c && { id: n, e: studentEntry(`sample:${n}`, c, /^\d+$/.test(n) ? Number(n) : undefined), text, sample: true }; });
      const b = await Promise.all(newCards().map(async (n) => { const e = await cardByNumber(n); return e && { id: n, e, text: e.meaningEn, sample: false }; }));
      setRows([...a, ...b].filter((x): x is Row => !!x));
    })();
  }, []);
  if (!rows) return <Loading message="Loading the cards…" />;
  const name = (r: Row) => (r.id === 'daf' ? 'Daf word' : r.id === 'old' ? 'Old daf word' : `Card ${r.id}`);
  if (k != null && rows[k]) {
    const r = rows[k];
    return (
      <ScrollView key={k} style={s.screen} contentContainerStyle={s.pad}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Nav t="‹ List" on={() => setK(null)} /><Text style={{ fontSize: 14, fontWeight: '600', color: C.inkSoft }}>{name(r)} · {k + 1} / {rows.length}</Text>
          <View style={{ flexDirection: 'row', gap: 6 }}><Nav t="‹" off={!k} on={() => setK(k - 1)} label="Previous card" /><Nav t="›" off={k === rows.length - 1} on={() => setK(k + 1)} label="Next card" /></View>
        </View>
        {r.sample && <Text style={{ fontSize: 13, lineHeight: 18, color: '#7A4A00', marginVertical: 6 }}>For Alexandre: an example of the drawing, not a result of the process.</Text>}
        <WordCard e={r.e} name={name(r).replace(/^./, (x) => x.toLowerCase())} />
      </ScrollView>
    );
  }
  const list = (sample: boolean) => rows.map((r, i) => (r.sample !== sample ? null : (
    <Pressable key={r.id + i} onPress={() => setK(i)} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderTopWidth: 1, borderTopColor: C.border, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: pressed ? C.accentSoft : '#fff' })}>
      <View style={{ flexShrink: 1 }}><Text style={{ fontSize: 14, fontWeight: '700', color: C.ink }}>{name(r)}</Text><Text style={{ fontSize: 14, color: C.inkSoft }}>{r.text}</Text></View>
      <Text style={{ fontSize: 20, color: C.ink }}>{r.e.he}</Text>
    </Pressable>)));
  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Nav t="‹ Back" on={onBack} />
      <Text accessibilityRole="header" style={{ fontSize: 24, fontWeight: '700', color: C.ink, marginVertical: 6 }}>The student’s card</Text>
      <Text style={{ fontSize: 15, fontWeight: '700', color: C.ink, marginTop: 8, marginBottom: 6 }}>Examples of the changes you approved</Text>
      <View style={box}>{list(true)}</View>
      <Text style={{ fontSize: 15, fontWeight: '700', color: C.ink, marginTop: 18 }}>The cards of the test ({rows.filter((r) => !r.sample).length})</Text>
      <Text style={{ fontSize: 13, lineHeight: 18, color: C.muted, marginBottom: 6 }}>Results of before the new rules. What you change and confirm in “Cards to review” shows here at once.</Text>
      <View style={box}>{list(false)}</View>
    </ScrollView>
  );
}
const box = { borderWidth: 1, borderColor: C.border, borderRadius: 12, overflow: 'hidden' as const, marginTop: 4 };
const Nav = ({ t, on, off, label }: { t: string; on: () => void; off?: boolean; label?: string }) => (
  <Pressable onPress={on} disabled={off} accessibilityRole="button" accessibilityLabel={label} style={{ alignSelf: 'flex-start', minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 999, backgroundColor: C.accentSoft, opacity: off ? 0.4 : 1 }}><Text style={{ fontSize: 15, fontWeight: '600', color: C.accent }}>{t}</Text></Pressable>
);
