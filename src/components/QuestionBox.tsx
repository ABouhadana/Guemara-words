// The yellow box of the review card: one question, closed at first; it closes by itself after the answer (owner, 28-29 Dec 2026).
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { C } from './ui';
import { Blocks } from './Blocks';
import { BookLinks } from './BookPage';
import type { Box, RSentence } from '../lib/reviewCard';
import { refOf } from '../lib/reviewCard';

export const RED = '#C53030';
/** A round radio button with its text: the look of every choice of ONE answer. */
export function RadioRow({ on, text, sub, onPress, half, disabled, tag }: { on: boolean; text: string; sub?: string; onPress: () => void; half?: boolean; disabled?: boolean; tag?: string }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={text} style={[q.radio, half && { flex: 1 }, on && { backgroundColor: '#fff', borderColor: C.accent }]}>
      <View style={q.ring}>{on && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: C.accent }} />}</View>
      <View style={{ flex: 1 }}>
        {!!tag && <Text style={q.tag}>{tag}</Text>}
        <Text style={{ fontSize: 14, lineHeight: 19, fontWeight: '600', color: C.ink }}>{text}</Text>
        {!!sub && <Text style={{ fontSize: 12, lineHeight: 17, color: C.ink }}>{sub}</Text>}
      </View>
    </Pressable>
  );
}
/** An action: white, thin navy border. */
export function Act({ title, onPress, label, style, color = C.accent }: { title: string; onPress: () => void; label?: string; style?: object; color?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [q.act, style, pressed && { opacity: 0.6 }]}>
      <Text style={{ fontSize: 13, lineHeight: 18, fontWeight: '600', color }}>{title}</Text>
    </Pressable>
  );
}
/** A sentence with the word marked; blue English = another word than the card's. */
/** English with the literal translation in bold (Steinsaltz's own bold, as on the students' card); `at`: where this piece starts. */
export function Literal({ t, b, at = 0 }: { t: string; b?: [number, number][]; at?: number }) {
  const out: React.ReactNode[] = [];
  let p = 0;
  (b ?? []).forEach(([i, j]) => {
    const x = Math.max(i - at, p), y = Math.min(j - at, t.length);
    if (x >= y) return;
    if (x > p) out.push(t.slice(p, x));
    out.push(<Text key={i} style={{ fontWeight: '700' }}>{t.slice(x, y)}</Text>);
    p = y;
  });
  if (p < t.length) out.push(t.slice(p));
  return <>{out}</>;
}

export function Sentence({ p, x, blue, line, size = 18, head }: { p: string; x?: RSentence; blue?: boolean; line?: { text: string; wait?: boolean } | null; size?: number; head?: string }) {
  if (!x) return <Text style={{ fontSize: 14, color: C.muted }}>{refOf(p)}: loading the sentence…</Text>;
  const mark = { backgroundColor: blue ? '#CFE3FA' : C.hl, fontWeight: '700' as const };
  return (
    <View style={q.sen}>
      {head !== '' && <Text style={{ fontSize: 12, lineHeight: 17, color: C.muted }}>{head ?? refOf(p)}</Text>}
      <Text style={{ fontSize: size, lineHeight: size * 1.6, color: C.ink, textAlign: 'right', writingDirection: 'rtl' }}>{x.he[0]}<Text style={{ backgroundColor: C.hl, fontWeight: '700' }}>{x.he[1]}</Text>{x.he[2]}</Text>
      <Text style={{ fontSize: 14, lineHeight: 20, color: C.ink, marginTop: 2 }}><Literal t={x.en[0]} b={x.b} />{!!x.en[1] && <Text style={mark}>{x.en[1]}</Text>}<Literal t={x.en[2]} b={x.b} at={x.en[0].length + x.en[1].length} /></Text>
      {!!line && <Text style={{ fontSize: 14, lineHeight: 20, color: line.wait ? RED : C.ink, marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: C.border }}><Text style={{ fontWeight: '700' }}>In the context of this phrase:</Text> {line.text}</Text>}
      <BookLinks p={p} />
    </View>
  );
}

export function BoxHead({ title, over, done, hint, open, onPress }: { title: string; over?: string; done?: string; hint?: string; open: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 4 }}>
      <View style={{ flex: 1 }}>
        {!!over && <Text style={{ fontSize: 12, lineHeight: 17, fontWeight: '600', color: C.ink }}>{over}</Text>}
        <Text style={{ fontSize: 15, lineHeight: 21, fontWeight: '700', color: RED }}>{title}</Text>
        {!open && !!done && <Text style={{ fontSize: 12, lineHeight: 17, fontWeight: '600', color: C.goodInk }}>✓ {done}</Text>}
        {!open && !done && !!hint && <Text style={{ fontSize: 12, lineHeight: 17, color: C.muted }}>{hint}</Text>}
      </View>
      <Text style={{ fontSize: 16, color: C.accent }}>{open ? '▴' : '▾'}</Text>
    </Pressable>
  );
}

export function QuestionBox({ b, open, onOpen, answer, onAnswer, sen, onSen, text, onCard, general, onGeneral, children, done, single, gone, suggested }: {
  b: Box; open: boolean; onOpen: () => void; answer?: { a: string; own?: string }; onAnswer: (a: { a: string; own?: string } | null) => void;
  sen: (p: string) => 'yes' | 'no' | undefined; onSen: (p: string, v: 'yes' | 'no') => void; text: (p: string) => RSentence | undefined;
  onCard: (n: string) => void; general?: string | null; onGeneral?: () => void; children?: React.ReactNode; done: boolean; single?: boolean; gone?: boolean;
  suggested?: boolean; // `answer` is the choice we suggest, he has not answered yet
}) {
  const [more, setMore] = useState(false);
  const [typing, setTyping] = useState<string | null>(null);
  const opt = b.options.find((o) => o.id === answer?.a);
  const label = (o: Box['options'][number]) => (single && b.one ? (o.id === 'yes' ? b.one.yes : b.one.no) : o.text);
  const g = b.general && (general ? b.general.answers[general] : null);
  const wait = !!b.general && !g;
  const yes = b.sentences?.filter((p) => sen(p) === 'yes').length ?? 0;
  const said = b.sentences ? (b.sentences.every((p) => sen(p)) ? `Your answer: ${yes ? `${yes} sentence${yes > 1 ? 's' : ''} added` : 'no sentence added'}` : 'Students now see enough sentences') : opt ? `${suggested ? 'Our suggestion' : 'Your answer'}: ${opt.own ? answer?.own : label(opt)}${suggested ? ' · tap to see why, or to change it' : ''}` : `You removed ${b.rows?.length === 2 ? 'both' : 'these'} meanings`;
  return (
    <View style={q.box}>
      <BoxHead title={single && b.one ? b.one.title : b.title} over={b.over} hint={b.hint} open={open} onPress={onOpen} done={done ? said : ''} />
      {open && (
        <View style={{ gap: 8, paddingBottom: 10 }}>
          <Blocks blocks={b.body} onCard={(n) => onCard(String(n))} />
          {children}
          {b.general && <Blocks blocks={g ? g.body : b.general.none} onCard={(n) => onCard(String(n))} />}
          {b.general && <Act title={g ? 'See this question ›' : 'Go to this question ›'} onPress={() => onGeneral?.()} />}
          {b.line && <Text style={{ fontSize: 14, lineHeight: 20, color: C.ink }}><Text style={{ fontWeight: '700' }}>In the context of this phrase:</Text> <Text style={{ color: RED }}>{b.line.text}</Text></Text>}
          {b.more && <Act title={more ? `${b.more.close} ▴` : `${b.more.open} ▾`} onPress={() => setMore(!more)} />}
          {b.more && more && <Blocks blocks={b.more.body} onCard={(n) => onCard(String(n))} />}
          {b.sentences?.map((p) => (
            <View key={p} style={{ gap: 6 }}>
              <Sentence p={p} x={text(p)} />
              <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 8 }}>
                <RadioRow half on={sen(p) === 'yes'} text="Yes, show it" onPress={() => onSen(p, 'yes')} />
                <RadioRow half on={sen(p) === 'no'} text="No" onPress={() => onSen(p, 'no')} />
              </View>
            </View>
          ))}
          {!wait && !!b.ask && <Text style={{ fontSize: 14, lineHeight: 20, fontWeight: '700', color: C.ink, marginTop: 4 }}>{b.ask}</Text>}
          {gone && <Text style={{ fontSize: 14, lineHeight: 20, color: C.ink }}>You removed these meanings from this card. Tap “+ Keep” to put a meaning back.</Text>}
          {!wait && !gone && !!b.options.length && (
            <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
              {b.options.map((o) => {
                const on = typing !== null ? !!o.own : answer?.a === o.id;
                const sub = g ? (g.proposal === o.id ? 'Our proposal' : '') : o.sub;
                return (
                  <View key={o.id} style={{ gap: 8 }}>
                    <RadioRow on={on} text={label(o)} sub={sub} tag={b.suggest === o.id ? 'OUR SUGGESTION' : undefined} onPress={() => { if (o.own) setTyping(typing === null ? answer?.own ?? '' : null); else { setTyping(null); onAnswer(answer?.a === o.id ? null : { a: o.id }); } }} />
                    {o.own && typing !== null && (
                      <View style={{ gap: 8 }}>
                        <TextInput value={typing} onChangeText={setTyping} autoFocus accessibilityLabel={o.own.label} placeholder={o.own.label} placeholderTextColor={C.muted} style={q.input} />
                        <Act title={o.own.button} onPress={() => { if (typing.trim()) { onAnswer({ a: o.id, own: typing.trim() }); setTyping(null); } }} />
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          )}
        </View>
      )}
      {!open && !!opt?.after && <View style={[q.sen, { marginBottom: 8 }]}><Blocks blocks={opt.after} onCard={(n) => onCard(String(n))} /></View>}
    </View>
  );
}

export const q = StyleSheet.create({
  box: { backgroundColor: C.warnSoft, borderWidth: 1, borderColor: '#D9A441', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 2 },
  radio: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.accentPale, borderWidth: 2, borderColor: C.accentLine, borderRadius: 14, paddingVertical: 8, paddingHorizontal: 10 },
  tag: { alignSelf: 'flex-start', fontSize: 10, lineHeight: 14, fontWeight: '700', letterSpacing: 0.5, color: '#fff', backgroundColor: C.accent, borderRadius: 4, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1, marginBottom: 3 },
  ring: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  act: { alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center', borderWidth: 1, borderColor: C.accent, borderRadius: 8, backgroundColor: '#fff', paddingHorizontal: 10, paddingVertical: 4 },
  sen: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10 },
  input: { minHeight: 44, fontSize: 16, borderWidth: 1, borderColor: C.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#fff', color: C.ink },
});
