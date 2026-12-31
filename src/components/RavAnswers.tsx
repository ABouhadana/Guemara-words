// Only on the owner's test copy: one button that saves what is confirmed as the Rav's final answers (owner, 2026-12-30).
import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { C } from './ui';
import CopyAnswers from './CopyAnswers';
import type { Answers } from '../lib/general';
import { flushCards, reloadCards, useCards } from '../lib/cards';
import { flush, reloadReview } from '../lib/useAnswers';
import { RavSaved, readRav, saveRav, useOnline } from '../lib/previewDb';

const RAV = 'R. Jessurun';
const SAVE_ON = true; // on again, 31 Dec 2026 (the Rav validates on the test page); false = "Test mode", nothing becomes the Rav's answer
export default function RavAnswers({ answers }: { answers: Answers }) {
  const { answers: cards, ready, list } = useCards();
  const online = useOnline();
  const [rav, setRav] = useState<RavSaved | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => readRav().then(setRav).catch(() => undefined);
  useEffect(() => { load(); }, []);

  if (online === 'no') {
    const again = async () => { setBusy(true); setError(''); await Promise.all([reloadReview(true), reloadCards(), load()]); await Promise.all([flush(), flushCards()]); setBusy(false); };
    return (
      <>
        <View accessibilityRole="alert" style={[box, { borderColor: '#B3261E', borderStyle: 'solid' }]}>
          <Text style={{ fontSize: 15, lineHeight: 21, color: C.ink }}><Text style={{ fontWeight: '700' }}>Not saved online.</Text> Your answers are only on this device for now. Please do not close the page.</Text>
          <Pressable onPress={again} disabled={busy} accessibilityRole="button" style={btn}><Text style={btnText}>{busy ? 'Trying…' : 'Try again'}</Text></Pressable>
        </View>
        <CopyAnswers answers={answers} />
      </>
    );
  }
  if (!SAVE_ON) return (
    <View style={box}>
      <Text style={{ fontSize: 15, lineHeight: 21, color: C.ink }}><Text style={{ fontWeight: '700' }}>Test mode.</Text> “Save as the Rav’s” is turned off. Nothing you confirm now becomes an answer of the Rav.</Text>
    </View>
  );
  if (!ready || !rav) return null;
  const isNew = (k: string, date: string) => !rav[k] || date > (rav[k].confirmed ?? rav[k].date);
  const held = new Set((list ?? []).filter((c) => c.hold).map((c) => c.n)); // a card held back is never saved as the Rav's
  const todo = Object.keys(cards).filter((n) => !held.has(n) && cards[n].done && isNew(`card-${n}`, cards[n].date)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const general = !!answers.confirmed && isNew('general', answers.confirmed);
  const saved = Object.keys(rav).filter((k) => k.startsWith('card-')).map((k) => k.slice(5)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const what = [todo.length && `${todo.length} confirmed card${todo.length === 1 ? '' : 's'}`, general && 'the general answers'].filter(Boolean).join(' and ');
  const save = async () => {
    setBusy(true); setError('');
    const x: Record<string, unknown> = Object.fromEntries(todo.map((n) => [`card-${n}`, { ...cards[n], by: RAV }]));
    if (general) x.general = { general: Object.fromEntries(Object.entries(answers.general).map(([k, v]) => [k, { ...v, by: RAV }])), words: Object.fromEntries(Object.entries(answers.words).map(([k, v]) => [k, { ...v, by: RAV }])), confirmed: answers.confirmed };
    try { setRav(await saveRav(x)); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  return (
    <View style={box}>
      {what ? (
        <>
          <Text style={{ fontSize: 15, lineHeight: 21, color: C.ink }}><Text style={{ fontWeight: '700' }}>To save as the Rav’s answers:</Text> {[todo.length && `card${todo.length === 1 ? '' : 's'} ${todo.join(', ')}`, general && 'the general answers'].filter(Boolean).join(' and ')}</Text>
          <Pressable onPress={save} disabled={busy} accessibilityRole="button" style={[btn, { backgroundColor: '#2C8558', borderColor: '#2C8558' }]}><Text style={[btnText, { color: '#fff' }]}>{busy ? 'Saving…' : `Save ${what} as the Rav’s`}</Text></Pressable>
        </>
      ) : <Text accessibilityLiveRegion="polite" style={{ fontSize: 15, lineHeight: 21, color: C.goodInk, fontWeight: '600' }}>{saved.length || rav.general ? '✓ All that is confirmed is saved as the Rav’s answers' : 'Nothing is confirmed yet'}</Text>}
      {!!error && <Text accessibilityRole="alert" style={{ fontSize: 14, color: '#B3261E' }}>Not saved. {error}</Text>}
      {(saved.length > 0 || !!rav.general) && <Text style={{ fontSize: 13, lineHeight: 18, color: C.muted }}>Saved: {[rav.general && 'general answers', saved.length && `card${saved.length === 1 ? '' : 's'} ${saved.join(', ')}`].filter(Boolean).join(' · ')}</Text>}
    </View>
  );
}
const box = { gap: 8, padding: 12, borderWidth: 1.5, borderStyle: 'dashed' as const, borderColor: '#B26A00', borderRadius: 10, backgroundColor: '#FFF8EA' };
const btn = { alignSelf: 'flex-start' as const, minHeight: 44, justifyContent: 'center' as const, paddingHorizontal: 14, borderWidth: 1, borderColor: C.accent, borderRadius: 10, backgroundColor: '#fff' };
const btnText = { fontSize: 15, fontWeight: '700' as const, color: C.accent };
