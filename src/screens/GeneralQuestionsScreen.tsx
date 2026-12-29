// "General questions": 28 questions about all the cards, asked once, before the cards (approved by the owner, 2026-12-29).
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { C, Loading, s } from '../components/ui';
import { Blocks, Pieces } from '../components/Blocks';
import { useCards } from '../lib/cards';
import { OtherCard } from './ReviewCardScreen';
import { SaveLine } from '../components/SaveLine';
import { Option, Question, ShortCard, answered, plain } from '../lib/general';
import { confirmGeneral, flush, setAnswer, useAnswers } from '../lib/useAnswers';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export default function GeneralQuestionsScreen({ onDone }: { onDone: () => void }) {
  const { data, answers, ready, error, state } = useAnswers();
  const [part, setPart] = useState(-1);
  const [open, setOpen] = useState('');
  const [example, setExample] = useState<Record<string, boolean>>({});
  const [change, setChange] = useState<Record<string, boolean>>({});
  const [card, setCard] = useState<number | null>(null);
  const [go, setGo] = useState(''); // the question to bring to the top of the screen
  const boxes = useRef<Record<string, unknown>>({});

  useEffect(() => () => { flush(); }, []);
  useEffect(() => {
    if (!go) return;
    const t = setTimeout(() => {
      (boxes.current[go] as { scrollIntoView?: (o: object) => void } | null)?.scrollIntoView?.({ block: 'start' });
      setGo('');
    }, 30);
    return () => clearTimeout(t);
  }, [go]);

  const { list: cards } = useCards();
  const [sub, setSub] = useState<string[]>([]); // cards opened from that card

  if (!ready) return <Loading message="Loading the questions…" />;
  if (!data) return <View style={s.center}><Text style={[s.body, { textAlign: 'center' }]}>{error}</Text></View>;

  const all = data.parts.flatMap((p) => p.questions);
  const A = answers.general;
  const isOk = (q: Question) => answered(q, A[q.id]);
  const left = all.filter((q) => !isOk(q)).length;
  const next = () => {
    const at = all.findIndex((q) => q.id === open);
    const q = all.find((x, i) => i > at && !isOk(x)) ?? all.find((x) => !isOk(x))!;
    setPart(data.parts.findIndex((p) => p.questions.includes(q)));
    setOpen(q.id);
    setGo(q.id);
  };
  const choose = (q: Question, o: Option) => {
    if (A[q.id]?.choice === o.id) { setAnswer('general', q.id, { choice: null, text: undefined }); return; }
    setAnswer('general', q.id, { choice: o.id, text: plain(o.text) });
    if (o.now) { setOpen(''); setGo(q.id); } else setChange({ ...change, [q.id + o.id]: true });
  };

  if (card != null) {
    const back = () => { setCard(null); setGo(open); };
    if (cards?.some((x) => x.n === String(card) && x.processed)) return <OtherCard key={sub.join()} n={sub[sub.length - 1] ?? String(card)} back={sub.length > 1 ? `card ${sub[sub.length - 2]}` : sub.length ? `card ${card}` : 'the question'} onBack={() => (sub.length ? setSub(sub.slice(0, -1)) : back())} onOpen={(n) => setSub([...sub, n])} />;
    return <CardView n={card} c={data.cards[card]} onBack={back} />;
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={{ fontSize: 24, fontWeight: '700', color: C.ink }}>General questions</Text>
        <Text style={g.text}>These questions are about all the cards, so we ask them only once. Each card teaches one word of the Gemara.</Text>
        <Text style={g.text}>For each question, you see how we do it now. You can agree, or choose something else.</Text>
        <SaveLine state={state} error={error} />
        {data.parts.map((p, i) => {
          const on = part === i;
          const n = p.questions.filter(isOk).length;
          const t = p.questions.length;
          return (
            <View key={p.title} style={g.part}>
              <Pressable onPress={() => { setPart(on ? -1 : i); setOpen(''); }} accessibilityRole="button" accessibilityState={{ expanded: on }} style={g.partHead}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, lineHeight: 22, fontWeight: '700', color: C.sandInk }}>{i + 1}. {p.title}</Text>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: n === t ? C.goodInk : '#8A4B00' }}>{n === t ? '✓ All answered' : n ? `${n} of ${t} answered` : plural(t, 'question')}</Text>
                </View>
                <Text style={g.arrow}>{on ? '▴' : '▾'}</Text>
              </Pressable>
              {on && (
                <View style={{ gap: 10, paddingBottom: 12 }}>
                  {p.questions.map((q) => {
                    const o = open === q.id;
                    const a = A[q.id];
                    const comment = a?.comment?.trim();
                    return (
                      <View key={q.id} ref={(v) => { boxes.current[q.id] = v; }} style={g.q}>
                        <Pressable onPress={() => setOpen(o ? '' : q.id)} accessibilityRole="button" accessibilityState={{ expanded: o }} style={g.qHead}>
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 12, fontWeight: '600', color: '#6B5A33', marginBottom: 2 }}>{all.indexOf(q) + 1} of {all.length}</Text>
                            <Text style={{ fontSize: 16, lineHeight: 21, fontWeight: '700', color: C.ink }}>{q.title}</Text>
                            {!o && isOk(q) && <Text style={g.said}>✓ Your answer: {a.text}{a.number ? `: ${a.number}` : ''}</Text>}
                            {!o && !!comment && <Text style={g.said}>✓ Your comment: {comment}</Text>}
                          </View>
                          <Text style={g.arrow}>{o ? '▴' : '▾'}</Text>
                        </Pressable>
                        {o && (
                          <View style={{ gap: 6, paddingBottom: 12 }}>
                            <Blocks blocks={q.text} onCard={setCard} />
                            {q.example.length > 0 && <Fold label="Example" color="#1F7A4C" on={!!example[q.id]} onPress={() => setExample({ ...example, [q.id]: !example[q.id] })} />}
                            {q.example.length > 0 && example[q.id] && <View style={g.side}><Blocks blocks={q.example} onCard={setCard} /></View>}
                            <Text style={{ fontSize: 15, fontWeight: '700', color: C.ink, marginTop: 4 }}>{q.ask}</Text>
                            <View accessibilityRole="radiogroup" accessibilityLabel={q.ask} style={{ gap: 8 }}>
                              {q.options.map((x) => {
                                const sel = a?.choice === x.id;
                                const k = q.id + x.id;
                                return (
                                  <View key={x.id} style={{ gap: 4 }}>
                                    <Pressable onPress={() => choose(q, x)} accessibilityRole="radio" accessibilityState={{ checked: sel }} style={[g.opt, x.now && g.optNow, sel && { borderColor: C.accent }, sel && !x.now && { backgroundColor: '#fff' }]}>
                                      <View style={g.radio}>{sel && <View style={g.dot} />}</View>
                                      <View style={{ flex: 1, alignItems: 'flex-start', gap: 5 }}>
                                        <Pieces t={x.text} style={{ fontSize: 14, lineHeight: 19, fontWeight: '600' }} />
                                        <View style={[g.pill, x.now ? g.pillNow : x.tone === 'g' ? g.pillGrey : g.pillWarn]}>
                                          <Text style={{ fontSize: 12, fontWeight: '700', color: x.now ? '#fff' : x.tone === 'g' ? '#4A4E5A' : '#8A4B00' }}>{x.now ? 'How we do it now' : x.effect}</Text>
                                        </View>
                                      </View>
                                    </Pressable>
                                    {!!x.number && sel && (
                                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                        <Text style={{ fontSize: 14, fontWeight: '600', color: C.ink }}>{x.number}</Text>
                                        <TextInput value={a?.number ?? ''} onChangeText={(v) => setAnswer('general', q.id, { number: v.replace(/\D/g, '') })} inputMode="numeric" autoFocus accessibilityLabel={x.number} style={g.number} />
                                      </View>
                                    )}
                                    {!!x.change && <Fold label="What would change?" color="#8A4B00" on={!!change[k]} onPress={() => setChange({ ...change, [k]: !change[k] })} />}
                                    {!!x.change && change[k] && <View style={[g.side, { borderLeftColor: '#D9A441' }]}><Blocks blocks={x.change} onCard={setCard} /></View>}
                                  </View>
                                );
                              })}
                            </View>
                            <Text style={{ fontSize: 14, fontWeight: '600', color: C.ink, marginTop: 8 }}>Your comment (optional)</Text>
                            <TextInput value={a?.comment ?? ''} onChangeText={(v) => setAnswer('general', q.id, { comment: v })} multiline accessibilityLabel={`Your comment on: ${q.title}`} style={g.comment} />
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>
      <View style={g.bar}>
        {left ? (
          <Pressable onPress={next} accessibilityRole="button" style={({ pressed }) => [g.barBtn, { backgroundColor: C.warnSoft, borderWidth: 2, borderColor: '#D9A441' }, pressed && { opacity: 0.6 }]}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: C.warnInk }}>{plural(left, 'question')} to answer</Text>
            <Text style={{ fontSize: 13, fontWeight: '500', color: C.warnInk }}>Tap to see the next one</Text>
          </Pressable>
        ) : (
          <Pressable onPress={() => { confirmGeneral(); onDone(); }} accessibilityRole="button" style={({ pressed }) => [g.barBtn, { backgroundColor: '#2C8558' }, pressed && { opacity: 0.6 }]}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: '#fff' }}>✓ Confirm</Text>
            <Text style={{ fontSize: 13, fontWeight: '500', color: '#fff' }}>Then back to the main page</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

function Fold({ label, color, on, onPress }: { label: string; color: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ expanded: on }} style={{ alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center' }}>
      <Text style={{ fontSize: 15, fontWeight: '600', color }}>{label} {on ? '▴' : '▾'}</Text>
    </Pressable>
  );
}

/** A card named in an example that did not go through the process yet: a short view. (The others open in full, to look at.) */
function CardView({ n, c, onBack }: { n: number; c?: ShortCard; onBack: () => void }) {
  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ padding: 16, gap: 10 }}>
      <Pressable onPress={onBack} accessibilityRole="button" style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' }}>
        <Text style={{ fontSize: 15, fontWeight: '600', color: C.accent }}>‹ Back to the question</Text>
      </Pressable>
      <Text accessibilityRole="header" style={{ fontSize: 24, fontWeight: '700', color: C.ink }}>Card {n}</Text>
      {c && (
        <View style={[s.card, { marginBottom: 0 }]}>
          <Text style={{ fontSize: 34, lineHeight: 46, textAlign: 'center', color: C.ink, writingDirection: 'rtl' }}>{c.he}</Text>
          {!!c.en && <Text style={{ fontSize: 17, fontWeight: '700', textAlign: 'center', color: C.ink }}>{c.en}</Text>}
        </View>
      )}
      {c?.first && <Text style={g.text}>{plural(c.count ?? 0, 'sentence')} for students. The first one:</Text>}
      {c?.first && <Blocks blocks={[c.first]} onCard={() => undefined} />}
      {!c?.first && <Text style={g.text}>This card is not final yet, so its meanings are not shown here.</Text>}
    </ScrollView>
  );
}

const g = StyleSheet.create({
  text: { fontSize: 15, lineHeight: 21.75, color: C.ink },
  arrow: { fontSize: 16, color: C.accent },
  part: { borderWidth: 2, borderColor: C.sandLine, borderRadius: 14, backgroundColor: C.sandPale, paddingHorizontal: 10 },
  partHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 52, paddingVertical: 6 },
  q: { backgroundColor: C.warnSoft, borderWidth: 1, borderColor: '#D9A441', borderRadius: 10, paddingHorizontal: 10 },
  qHead: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingVertical: 8 },
  said: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: C.goodInk, marginTop: 2 },
  side: { borderLeftWidth: 3, borderLeftColor: '#1F7A4C', paddingLeft: 10, marginBottom: 6 },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingVertical: 10, paddingHorizontal: 12, borderWidth: 2, borderColor: C.accentLine, borderRadius: 14, backgroundColor: C.accentPale },
  optNow: { backgroundColor: '#F0F8F3', borderColor: '#8FC3A6' },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.accent },
  pill: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 2 },
  pillNow: { backgroundColor: C.goodInk },
  pillWarn: { backgroundColor: '#FFF1DA', borderWidth: 1, borderColor: '#D9A441' },
  pillGrey: { backgroundColor: '#EEEAE0' },
  number: { width: 96, minHeight: 44, fontSize: 17, fontWeight: '600', borderWidth: 1, borderColor: C.accent, borderRadius: 8, paddingHorizontal: 10, backgroundColor: '#fff', color: C.ink },
  comment: { minHeight: 60, fontSize: 16, borderWidth: 1, borderColor: '#C9C3B4', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: '#fff', color: C.ink, textAlignVertical: 'top' },
  bar: { paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.bg },
  barBtn: { minHeight: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingVertical: 6 },
});
