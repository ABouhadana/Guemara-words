// "Cards to review": the list of the cards with its filters (approved by the owner, 2026-12-29). Part of the reviewer's first page.
import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { C } from '../components/ui';
import { SaveLine } from '../components/SaveLine';
import { CardRow, FILTERS, MARKS, View as Page, choose, doneOf, doubtOf, nameOf, noteOf, openQueue, readyOf, search, setView, useCards } from '../lib/cards';
import { useAnswers } from '../lib/useAnswers';
import { ProposedWordsList } from './ProposedWordsScreen';
import { OtherCard } from './ReviewCardScreen';

let lastSearch = ''; // the search is kept when he comes back from a card
const cards = (n: number) => `${n} card${n === 1 ? '' : 's'}`;

export default function CardsToReview({ onOpen }: { onOpen: () => void }) {
  const st = useCards();
  const { words } = useAnswers();
  const [level, setLevel] = useState(false);
  const [help, setHelp] = useState(false);
  const [many, setMany] = useState(40); // the long lists are drawn little by little
  const [q, setQ] = useState(lastSearch);
  const [look, setLook] = useState<string[]>([]); // a card not processed yet, opened only to look at
  const { list, answers, view: v } = st;
  if (!list) return null;
  const go = (x: Partial<Page>) => { setMany(40); setView(x); };
  const ready = list.filter(readyOf);
  const heldN = list.filter((c) => c.processed && c.hold && (!v.level || c.level === v.level)).length;
  const done = ready.filter((c) => doneOf(c, answers)).length;
  const inLevel = (yes: boolean) => list.filter((c) => (yes ? readyOf(c) : !c.processed) && (!v.level || c.level === v.level)).length;
  const { shown, queue, first, names, chosen, countF, countM } = choose(st, list);
  const flip = <T,>(a: T[], x: T) => (a.includes(x) ? a.filter((y) => y !== x) : [...a, x]);
  const open = (i: number) => { openQueue(queue.map((c) => c.n), i, names); onOpen(); };
  const openRow = (c: CardRow) => (readyOf(c) ? open(queue.indexOf(c)) : setLook([c.n]));
  const type = (x: string) => { lastSearch = x; setQ(x); setMany(40); };
  const hits = q.trim() ? search(list, q) : null;
  const openHit = (c: CardRow) => { if (!readyOf(c)) { setLook([c.n]); return; } const ids = hits!.filter(readyOf).map((x) => x.n); openQueue(ids, ids.indexOf(c.n), `“${q.trim()}”`); onOpen(); };
  const onlyDone = v.only.length === 1 && v.only[0] === 'confirmed';
  const pct = ready.length ? (100 * done) / ready.length : 0;

  return (
    <View style={{ gap: 12 }}>
      <View>
        <Text accessibilityRole="header" style={{ fontSize: 20, fontWeight: '700', color: C.accent }}>CARDS TO REVIEW</Text>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={k.grey}>{ready.length - done} to review</Text>
          <Text style={k.grey}>{done} of {ready.length} confirmed</Text>
        </View>
        <View accessibilityRole="progressbar" accessibilityLabel="Cards confirmed" accessibilityValue={{ min: 0, max: ready.length, now: done }} style={{ height: 10, borderRadius: 99, backgroundColor: '#ECE7DC', overflow: 'hidden', marginTop: 8 }}>
          <View style={{ height: 10, width: `${pct}%`, backgroundColor: '#2C8558' }} />
        </View>
      </View>
      <SaveLine state={st.state} error={st.error} />
      <View style={{ justifyContent: 'center' }}>
        <TextInput value={q} onChangeText={type} placeholder="Search: N°, Hebrew, English, French" accessibilityLabel="Search a card: number, Hebrew, English or French" placeholderTextColor={C.muted} autoCorrect={false} autoCapitalize="none" returnKeyType="search" style={k.search} />
        {!!q && <Pressable onPress={() => type('')} accessibilityRole="button" accessibilityLabel="Clear the search" style={k.clear}><Text style={{ fontSize: 18, color: C.muted }}>✕</Text></Pressable>}
      </View>
      {hits ? (
        <View style={{ gap: 6 }}>
          <Text accessibilityLiveRegion="polite" style={k.grey}>{hits.length ? `${cards(hits.length)} found` : 'No card found. Try another spelling, or the card number.'}</Text>
          {hits.slice(0, many).map((c) => <Row key={c.n} c={c} st={st} onPress={() => openHit(c)} />)}
          {hits.length > many && <Pressable onPress={() => setMany(many + 60)} accessibilityRole="button" style={k.more}><Text style={{ fontSize: 14, fontWeight: '600', color: C.accent }}>Show more ({hits.length - many})</Text></Pressable>}
        </View>
      ) : (<>
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: '#ECE7DC', borderRadius: 10, padding: 3, gap: 2 }}>
        {([['yes', 'Processed', inLevel(true)], ['no', 'Not processed', inLevel(false)], ['words', 'Proposed words', words?.length ?? 0]] as const).map(([id, l, m]) => (
          <Pressable key={id} onPress={() => go({ tab: id })} accessibilityRole="tab" accessibilityState={{ selected: v.tab === id }} style={[k.tab, v.tab === id && { backgroundColor: '#fff' }]}>
            <Text style={{ fontSize: 17, lineHeight: 20, fontWeight: '700', color: v.tab === id ? C.accent : C.inkSoft }}>{m}</Text>
            <Text style={{ fontSize: 13, lineHeight: 17, fontWeight: '600', color: v.tab === id ? C.accent : C.inkSoft, textAlign: 'center' }}>{l}</Text>
          </Pressable>
        ))}
      </View>
      {v.tab === 'words' ? <ProposedWordsList /> : (
        <>
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 }}>
              <Text style={k.label}>{v.tab === 'yes' ? 'Show only' : 'Marks'}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                {chosen > 0 && <Pressable onPress={() => go({ only: [], marks: [] })} accessibilityRole="button" style={{ minHeight: 36, justifyContent: 'center' }}><Text style={{ fontSize: 14, fontWeight: '600', color: '#1D4ED8' }}>Clear</Text></Pressable>}
                <Pressable onPress={() => setHelp(true)} accessibilityRole="button" accessibilityLabel="What the filters mean" style={k.help}><Text style={{ fontSize: 13, fontWeight: '700', color: C.accent }}>ⓘ Filters</Text></Pressable>
              </View>
            </View>
            {v.tab === 'yes' && (
              <>
                <Tiles>{FILTERS.map(([id, l]) => <Tile key={id} label={l} n={countF(id)} on={v.only.includes(id)} onPress={() => go({ only: flip(v.only, id) })} />)}</Tiles>
                <Text style={[k.label, { marginTop: 8 }]}>Marks</Text>
              </>
            )}
            <Tiles>{MARKS.map(([id, l]) => <Tile key={id} label={l} n={countM(id)} on={v.marks.includes(id)} onPress={() => go({ marks: flip(v.marks, id) })} />)}</Tiles>
          </View>
          <View style={{ borderWidth: 2, borderColor: C.sandLine, borderRadius: 14, backgroundColor: C.sandPale, paddingHorizontal: 10 }}>
            <Pressable onPress={() => setLevel(!level)} accessibilityRole="button" accessibilityState={{ expanded: level }} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44 }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: C.sandInk }}>Level: {v.level ? `Niveau ${v.level}` : 'all'}</Text>
              <Text style={{ fontSize: 16, color: C.accent }}>{level ? '▴' : '▾'}</Text>
            </Pressable>
            {level && (
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                {[0, 1, 2, 3, 4].map((l) => (
                  <Pressable key={l} onPress={() => go({ level: l })} accessibilityRole="button" accessibilityLabel={l ? `Niveau ${l}` : 'All levels'} accessibilityState={{ selected: v.level === l }} style={[k.level, v.level === l && { backgroundColor: C.accent }]}>
                    <Text style={{ fontSize: 14, fontWeight: '600', color: v.level === l ? '#fff' : C.accent }}>{l || 'All'}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
          {v.tab === 'no' ? <Text style={k.info}>We are still working on these cards. You can open a card to look at it. You can change it when it is processed.</Text> : queue.length > 0 && (
            <Pressable onPress={() => open(first)} accessibilityRole="button" style={({ pressed }) => [k.start, pressed && { opacity: 0.7 }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', letterSpacing: 0.5, color: C.accent }}>{done && !chosen ? 'CONTINUE' : 'START HERE'}</Text>
                <Text style={{ fontSize: 18, lineHeight: 25, fontWeight: '700', color: C.ink }}>{onlyDone ? `See ${queue.length} confirmed card${queue.length === 1 ? '' : 's'}` : `Review ${cards(queue.length)}`}</Text>
                <Text numberOfLines={1} style={{ fontSize: 13, color: C.muted, fontWeight: chosen ? '700' : '400' }}>{chosen ? names : `${first ? 'Next' : 'First'}: ${nameOf(queue[first])}, “${queue[first].en}”`}</Text>
              </View>
              <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: C.accent }}><Text style={{ color: '#fff', fontSize: 20, fontWeight: '700' }}>→</Text></View>
            </Pressable>
          )}
          {v.tab === 'yes' && heldN > 0 && !chosen && <Text style={k.info}>{cards(heldN)} in this list {heldN === 1 ? 'is' : 'are'} marked “Not ready yet”: we are still checking {heldN === 1 ? 'it' : 'them'}. You can open {heldN === 1 ? 'it' : 'them'}, only to look at. {heldN === 1 ? 'It is' : 'They are'} not counted in the cards to review.</Text>}
          <View style={{ gap: 6 }}>
            {shown.slice(0, many).map((c) => <Row key={c.n} c={c} st={st} onPress={() => openRow(c)} />)}
            {shown.length > many && <Pressable onPress={() => setMany(many + 60)} accessibilityRole="button" style={k.more}><Text style={{ fontSize: 14, fontWeight: '600', color: C.accent }}>Show more ({shown.length - many})</Text></Pressable>}
            {!shown.length && <Text style={k.info}>{!chosen && v.tab === 'yes' && !!ready.length && done === ready.length ? '✓ All the processed cards are confirmed. Thank you.' : onlyDone && !v.marks.length ? 'No card is confirmed yet. Only a card you confirm now, after the new process, counts.' : 'No card here with this choice.'}</Text>}
          </View>
        </>
      )}
      </>)}
      {help && <Help onClose={() => setHelp(false)} />}
      {look.length > 0 && <OtherCard key={look.join()} n={look[look.length - 1]} back={look.length > 1 ? `card ${look[look.length - 2]}` : 'the list'} onBack={() => setLook(look.slice(0, -1))} onOpen={(n) => setLook([...look, n])} />}
    </View>
  );
}

function Tiles({ children }: { children: React.ReactNode }) {
  const a = React.Children.toArray(children);
  return <View style={{ gap: 8 }}>{a.map((_, i) => (i % 2 ? null : <View key={i} style={{ flexDirection: 'row', gap: 8 }}>{a.slice(i, i + 2)}</View>))}</View>;
}

function Tile({ label, n, on, onPress }: { label: string; n: number; on: boolean; onPress: () => void }) {
  const ink = on ? '#fff' : n ? C.accent : C.muted;
  return (
    <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${label}, ${n}`} style={[k.tile, !n && !on && { borderColor: '#D8D2C3' }, on && { backgroundColor: C.accent }]}>
      <Text style={{ fontSize: 14, lineHeight: 18, fontWeight: '600', color: ink, flexShrink: 1 }}>{label}</Text>
      <Text style={{ fontSize: 16, fontWeight: '700', color: ink }}>{n}</Text>
    </Pressable>
  );
}

/** The marks of a card, the same words as the filters. */
export function Flags({ c, st }: { c: CardRow; st: ReturnType<typeof useCards> }) {
  const d = doneOf(c, st.answers);
  const f: [string, string, string][] = [];
  if (!c.processed) f.push(['Not processed', '#ECE7DC', '#5A5E69']);
  else if (c.hold) f.push(['Not ready yet', '#ECE7DC', '#5A5E69']);
  else if (d) f.push(d === 'notkept' ? ['Not kept', '#ECE7DC', '#5A5E69'] : ['✓ Confirmed', '#E3F1E8', C.goodInk]);
  else if (c.kind === 'changed') f.push(['Changed', '#FBE9CF', '#8A4B00']);
  if (doubtOf(c, st.answers)) f.push(['⚑ Doubt', '#FBE3E0', '#9B2C1F']);
  if (noteOf(c, st.answers).trim()) f.push(['✎ Card note', '#F1EADB', '#6B4E12']);
  if (!f.length) return null;
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 5 }}>{f.map(([t, bg, ink]) => <Text key={t} style={{ fontSize: 12, lineHeight: 16, fontWeight: '600', color: ink, backgroundColor: bg, borderRadius: 6, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 2 }}>{t}</Text>)}</View>;
}

function Row({ c, st, onPress }: { c: CardRow; st: ReturnType<typeof useCards>; onPress: () => void }) {
  const why = c.hold ? c.hold : c.processed && !doneOf(c, st.answers) ? `${c.why ?? ''}${st.skipped.includes(c.n) ? ' · Skipped' : ''}` : '';
  const note = noteOf(c, st.answers).trim();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [k.row, !readyOf(c) && { backgroundColor: '#F3EFE5' }, pressed && { opacity: 0.6 }]}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 14, lineHeight: 19, color: C.ink }}>{nameOf(c)}</Text>
        <Text style={{ fontSize: 15, lineHeight: 20, fontWeight: '700', color: C.ink }}>{c.en}</Text>
        {!!why && <Text style={k.y}>{why}</Text>}
        {st.view.marks.includes('note') && !!note && <Text style={k.y}>“{note}”</Text>}
        <Flags c={c} st={st} />
      </View>
      <Text style={{ fontSize: 22, lineHeight: 32, color: C.ink, writingDirection: 'rtl', flexShrink: 1 }}>{c.he}</Text>
      <Text accessibilityLabel={readyOf(c) ? undefined : 'Only to look at'} style={{ fontSize: 14, color: C.ink }}>{readyOf(c) ? '›' : '🔒 ›'}</Text>
    </Pressable>
  );
}

const HELP: [string, [string, string, string?][]][] = [
  ['The three lists', [
    ['Processed', 'We checked this card with the new process. It is ready for you.'],
    ['Not processed', 'We are still working on this card. You can open it, only to look at. You can change it when it is processed.'],
    ['Proposed words', 'These expressions have no card yet. You choose which ones should have a card.', '“Twilight”. Word for word, it is “between the suns”. So we propose a card.'],
  ]],
  ['Show only: each card is in one of these', [
    ['Changed', 'You confirmed this card before. Now something is different. Please look at it.', 'Card 462. You confirmed “Minor; small” as one meaning. Now we find two meanings.'],
    ['Same meaning', 'You confirmed this card before. The meaning has not changed. Please check it and confirm it again.', 'Card 433, “Altar”. Only the first sentence is new.'],
    ['New card', 'You have never reviewed this card.', '“Blemish; defect”. We added this word to the list.'],
    ['✓ Confirmed', 'You finished this card in this review. What you confirmed before does not count. A new card you chose not to keep is also here.', 'Card 433. You confirmed it in December. It comes here only when you confirm it again.'],
  ]],
  ['Marks: a card can have one, both or none', [
    ['⚑ Doubt', 'You marked a doubt on this card.', 'Card 329 is in “Changed” and also has a doubt.'],
    ['✎ Card note', 'You wrote a note on the whole card. A note on one meaning does not count.', 'Card 18. Your note: “Need a context for the second meaning”.'],
  ]],
  ['Several filters together', [
    ['Changed and New card', 'You see all the changed cards and all the new cards.'],
    ['Changed and Doubt', 'You see only the changed cards that have a doubt.'],
  ]],
];

function Help({ onClose }: { onClose: () => void }) {
  const [ex, setEx] = useState('');
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center' }}>
        <Pressable onPress={onClose} accessibilityLabel="Close" style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(31,36,48,0.45)' }]} />
        <View accessibilityViewIsModal accessibilityLabel="What the filters mean" style={{ width: '100%', maxWidth: 560, maxHeight: '90%', backgroundColor: C.bg, borderTopLeftRadius: 18, borderTopRightRadius: 18 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 16, paddingRight: 6, paddingTop: 10 }}>
            <Text accessibilityRole="header" style={{ fontSize: 19, fontWeight: '700', color: C.ink }}>What the filters mean</Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 20, color: C.muted }}>✕</Text></Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 20 }}>
            {HELP.map(([h, rows]) => (
              <View key={h}>
                <Text style={[k.label, { fontWeight: '600', marginTop: 12, marginBottom: 6 }]}>{h}</Text>
                <View style={{ backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 12, paddingHorizontal: 12 }}>
                  {rows.map(([a, b, x], i) => (
                    <View key={a} style={{ paddingVertical: 9, borderTopWidth: i ? 1 : 0, borderTopColor: '#EEEAE0' }}>
                      <Text style={{ fontSize: 15, lineHeight: 21, color: C.ink }}><Text style={{ fontWeight: '700' }}>{a}.</Text> {b}</Text>
                      {!!x && <Pressable onPress={() => setEx(ex === a ? '' : a)} accessibilityRole="button" accessibilityState={{ expanded: ex === a }} style={{ alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' }}><Text style={{ fontSize: 14, fontWeight: '600', color: '#1F7A4C' }}>Example {ex === a ? '▴' : '▾'}</Text></Pressable>}
                      {!!x && ex === a && <View style={{ borderLeftWidth: 3, borderLeftColor: '#1F7A4C', paddingLeft: 10 }}><Text style={{ fontSize: 14, lineHeight: 20, color: C.ink }}>{x}</Text></View>}
                    </View>
                  ))}
                </View>
              </View>
            ))}
            <Pressable onPress={onClose} accessibilityRole="button" style={{ minHeight: 50, marginTop: 14, borderRadius: 12, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 16, fontWeight: '600', color: C.accent }}>Got it</Text></Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const k = StyleSheet.create({
  search: { minHeight: 48, borderWidth: 1, borderColor: C.accent, borderRadius: 10, backgroundColor: '#fff', color: C.ink, fontSize: 16, paddingLeft: 12, paddingRight: 46 },
  clear: { position: 'absolute', right: 2, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  grey: { fontSize: 14, color: C.inkSoft },
  tab: { flex: 1, minHeight: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingVertical: 5, paddingHorizontal: 2 },
  label: { fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase', color: C.muted },
  help: { minHeight: 36, justifyContent: 'center', borderWidth: 1, borderColor: C.accent, borderRadius: 999, backgroundColor: '#fff', paddingHorizontal: 10 },
  tile: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, borderWidth: 1, borderColor: C.accent, borderRadius: 10, backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 4 },
  level: { flex: 1, minHeight: 44, borderWidth: 1, borderColor: C.accent, borderRadius: 10, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  start: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 14, padding: 14, borderWidth: 2, borderColor: C.accent, backgroundColor: '#fff' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64, backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10 },
  y: { fontSize: 13, lineHeight: 18, color: C.inkSoft, marginTop: 2 },
  info: { fontSize: 14, lineHeight: 20, color: C.inkSoft },
  more: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
