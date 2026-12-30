// A card that did not go through the new process yet: the reviewer can open it, only to look at (owner, 2026-12-30).
// A Core card is shown as it is in the app today; a new word has only our first draft (draft-cards.json, private).
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { C, Loading } from '../components/ui';
import { WordCard } from '../components/StudentCard';
import { CardRow, doubtOf, nameOf, noteOf, useCards } from '../lib/cards';
import { LEX_BY_N, lexEntry, lexInfo, loadDecisions, studentEntry } from '../lib/lexicon';
import { readPrivate } from '../lib/privateData';
import { hiddenCard, hiddenOther, type StudentCard } from '../lib/studentCards';
import type { WordEntry } from '../lib/words';

let drafts: Promise<Record<string, StudentCard> | null> | null = null;
const loadDrafts = () => (drafts ??= readPrivate<Record<string, StudentCard>>('draft-cards.json').catch((e) => { drafts = null; throw e; }));

type Found = { e: WordEntry | null; hidden: string[]; all: boolean };
async function find(row: CardRow): Promise<Found> {
  const w = LEX_BY_N.get(Number(row.n));
  if (!w) {
    const d = (await loadDrafts())?.[row.n];
    return { e: d ? studentEntry(`new:${row.n}`, d) : null, hidden: [], all: false };
  }
  const [info, decisions] = await Promise.all([lexInfo(), loadDecisions()]);
  const d = decisions[w.n];
  const e = lexEntry(w, info[w.n], d, true);
  return { e: e && { ...e, he: row.he }, hidden: (d?.extras ?? []).map((x) => x.text).filter((x) => hiddenOther(w.n, x, d?.date)), all: hiddenCard(w.n, d?.date) };
}

export default function LookCard({ row }: { row: CardRow }) {
  const { answers } = useCards();
  const [x, setX] = useState<Found | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    find(row).then((y) => { if (live) setX(y); }).catch((e) => { if (live) setError((e as Error).message); });
    return () => { live = false; };
  }, [row]);
  const draft = row.n[0] === 'w';
  const note = noteOf(row, answers).trim();
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 12 }}>
      <Text accessibilityRole="header" style={{ fontSize: 24, fontWeight: '700', color: C.ink }}>{nameOf(row)}</Text>
      <View style={k.lock}>
        <Text style={k.b}>🔒 Only to look at</Text>
        <Text style={k.t}>{draft ? 'This is our first draft. The meanings and the sentences are not checked yet, and students do not see this card.' : 'This is the card as it is in the app today. We did not check it with the new process yet.'} You can change it when it is processed.</Text>
      </View>
      {error ? <Text style={k.t}>{error}</Text> : !x ? <Loading message="Loading the card…" /> : x.e ? <WordCard e={x.e} name={nameOf(row).replace(/^./, (y) => y.toLowerCase())} /> : (
        <View style={k.box}><Text style={{ fontSize: 30, lineHeight: 44, textAlign: 'center', color: C.ink, writingDirection: 'rtl' }}>{row.he}</Text><Text style={[k.b, { textAlign: 'center' }]}>{row.en}</Text><Text style={k.t}>No sentence is prepared for this card yet.</Text></View>
      )}
      {x?.all && <View style={k.box}><Text style={k.t}>Students do not see this card for now.</Text></View>}
      {!!x?.hidden.length && <View style={k.box}><Text style={k.t}>Students do not see for now: {x.hidden.map((y) => `“${y}”`).join(', ')}</Text></View>}
      {doubtOf(row, answers) && <View style={k.box}><Text style={k.b}>⚑ Doubt</Text><Text style={k.t}>{answers[row.n]?.doubtWhy || 'This card has a doubt.'}</Text></View>}
      {!!note && <View style={k.box}><Text style={k.b}>✎ Note for the card</Text><Text style={k.t}>{note}</Text></View>}
    </ScrollView>
  );
}

const k = StyleSheet.create({
  lock: { backgroundColor: '#ECE7DC', borderRadius: 12, padding: 12, gap: 4 },
  box: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 12, gap: 4 },
  b: { fontSize: 15, lineHeight: 21, fontWeight: '700', color: C.ink },
  t: { fontSize: 15, lineHeight: 21, color: C.ink },
});
