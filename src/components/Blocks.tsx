// Draws the blocks of the reviewer's private texts (general questions): paragraphs, tables, words, sentences with the word marked.
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { C } from './ui';
import type { Block, Piece } from '../lib/general';
import { PREVIEW } from '../lib/settings';

const STYLE: Record<string, object> = {
  b: { fontWeight: '700' }, s: { fontSize: 12, color: C.muted }, m: { backgroundColor: C.hl, fontWeight: '700' }, he: {}, red: { color: C.bad }, g: { fontSize: 15, lineHeight: 26, color: C.muted }, blue: { color: '#0B5FD7' },
  dif: { color: '#C00000', fontWeight: '700', backgroundColor: '#FFD9D6' }, // where two spellings differ: always red, easy to see on a phone (owner, 2026-12-31)
  pill: { fontSize: 12, fontWeight: '700', color: '#fff', backgroundColor: C.goodInk, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 2 },
  pillw: { fontSize: 12, fontWeight: '700', color: '#8A4B00', backgroundColor: '#FFF1DA', borderWidth: 1, borderColor: '#D9A441', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 2 },
};

export function Pieces({ t, style, onCard, rtl }: { t: Piece[]; style?: object; onCard?: (n: number) => void; rtl?: boolean }) {
  const one = (p: Piece, i: number): React.ReactNode => {
    if (typeof p === 'string') return p;
    const [k, ...rest] = p;
    if (k === 'card') return <Text key={i} onPress={() => onCard?.(Number(rest[0]))} accessibilityRole="button" accessibilityLabel={`Open card ${rest[0]}`} style={b.cardText}>{`Card ${rest[0]} ›`}</Text>;
    return <Text key={i} style={STYLE[k]}>{rest.map(one)}</Text>;
  };
  return <Text style={[b.text, rtl && { writingDirection: 'rtl', textAlign: 'right' }, style]}>{t.map(one)}</Text>;
}

/** A line of text; a card's button inside it stands on a line of its own, so that it is easy to tap. */
function Line({ t, style, onCard }: { t: Piece[]; style?: object; onCard: (n: number) => void }) {
  const out: React.ReactNode[] = [];
  let run: Piece[] = [];
  const flush = (k: number) => { if (run.some((x) => typeof x !== 'string' || x.trim())) out.push(<Pieces key={`t${k}`} t={run} style={style} />); run = []; };
  t.forEach((p, i) => {
    if (typeof p !== 'string' && p[0] === 'card') { flush(i); out.push(<CardButton key={i} n={Number(p[1])} onCard={onCard} />); } else run.push(p);
  });
  flush(t.length);
  return out.length === 1 ? <>{out}</> : <View style={{ gap: 4 }}>{out}</View>;
}

export function CardButton({ n, onCard }: { n: number; onCard: (n: number) => void }) {
  return (
    <Pressable onPress={() => onCard(n)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Open card ${n}`} style={({ pressed }) => [b.card, pressed && { opacity: 0.6 }]}>
      <Text style={b.cardLabel}>Card {n} ›</Text>
    </Pressable>
  );
}

export function Blocks({ blocks, onCard }: { blocks: Block[]; onCard: (n: number) => void }) {
  return <View style={{ gap: 6 }}>{blocks.map((x, i) => <One key={i} x={x} onCard={onCard} />)}</View>;
}

function One({ x, onCard }: { x: Block; onCard: (n: number) => void }) {
  switch (x.k) {
    case 'p': return x.t.length === 1 && typeof x.t[0] !== 'string' && x.t[0][0].startsWith('pill') ? <View style={{ alignItems: 'flex-start' }}><Pieces t={x.t} /></View> : <Line t={x.t} onCard={onCard} />;
    case 'box': return <View style={b.white}><Pieces t={x.t} style={b.small} /></View>;
    case 'todo': return PREVIEW ? <View style={b.todo}><Line t={x.t} style={{ fontSize: 14, color: '#7A4A00' }} onCard={onCard} /></View> : null; // only for the owner's test copy
    case 'card': return <CardButton n={x.n} onCard={onCard} />;
    case 'ul': case 'ol':
      return <View style={{ gap: 4 }}>{x.i.map((t, i) => <View key={i} style={{ flexDirection: 'row', gap: 8 }}><Text style={[b.text, { width: 18, textAlign: 'right' }]}>{x.k === 'ol' ? `${i + 1}.` : '•'}</Text><View style={{ flex: 1 }}><Pieces t={t} /></View></View>)}</View>;
    case 'table':
      return <View style={[b.white, { gap: 4 }]}>{x.r.map(([l, r], i) => <View key={i} style={{ flexDirection: 'row', gap: 14 }}><View style={{ flex: 1 }}><Pieces t={l} style={b.small} /></View><Pieces t={r} style={[b.small, { textAlign: 'right', maxWidth: '55%' }] as unknown as object} /></View>)}</View>;
    case 'scroll': return <ScrollView style={{ maxHeight: 420, borderRadius: 10 }} nestedScrollEnabled><Blocks blocks={x.b} onCard={onCard} /></ScrollView>;
    case 'sen':
      return (
        <View style={b.white}>
          <Text style={b.ref}>{x.ref}</Text>
          <Pieces t={x.he} rtl style={{ fontSize: 18, lineHeight: 28 }} />
          <Pieces t={x.en} style={b.small} />
        </View>
      );
    case 'words':
      return (
        <View style={b.white}>
          {x.h.length > 0 && <Line t={x.h} style={b.ref} onCard={onCard} />}
          <View style={{ flexDirection: 'row-reverse', flexWrap: 'wrap', columnGap: 16, marginVertical: 4 }}>
            {x.w.map(([he, en], i) => (
              <View key={i} style={{ alignItems: x.right ? 'flex-end' : 'center' }}>
                <Pieces t={he} rtl style={x.big ? { fontSize: 30, lineHeight: 44, textAlign: 'center' } : { fontSize: 22, lineHeight: 32, textAlign: 'center' }} />
                <Line t={en} style={{ fontSize: 12, lineHeight: 17, color: C.muted, textAlign: 'center' }} onCard={onCard} />
              </View>
            ))}
          </View>
        </View>
      );
    case 'kept': // a picture of the end of the review card
      return (
        <View style={b.fold}>
          <View style={b.foldHead}><Text style={{ fontSize: 14, fontWeight: '700', color: C.sandInk }}>{x.h}</Text><Text style={{ fontSize: 16, color: C.accent }}>▴</Text></View>
          <View style={[b.white, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 }]}>
            <View style={{ flex: 1 }}><Pieces t={x.t} style={b.small} /></View>
            <View style={b.keep}><Text style={{ color: C.accent, fontWeight: '600', fontSize: 14 }}>{x.a}</Text></View>
          </View>
        </View>
      );
  }
}

const b = StyleSheet.create({
  text: { fontSize: 15, lineHeight: 21.75, color: C.ink },
  small: { fontSize: 14, lineHeight: 20 },
  ref: { fontSize: 12, lineHeight: 17, color: C.muted },
  white: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10 },
  card: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center', borderWidth: 1, borderColor: C.accent, borderRadius: 8, backgroundColor: '#fff', paddingHorizontal: 10, paddingVertical: 3, marginVertical: 2 },
  cardLabel: { color: C.accent, fontSize: 13, fontWeight: '600' },
  cardText: { color: C.accent, fontWeight: '600', textDecorationLine: 'underline' },
  todo: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#B26A00', borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10, backgroundColor: '#FFF8EA' },
  fold: { borderWidth: 2, borderColor: C.sandLine, borderRadius: 14, backgroundColor: C.sandPale, paddingHorizontal: 10 },
  foldHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 40 },
  keep: { borderWidth: 1, borderColor: C.accent, borderRadius: 8, paddingVertical: 5, paddingHorizontal: 10 },
});
