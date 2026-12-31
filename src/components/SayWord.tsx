// Only on the owner's test copy: 🔊 says the word of the card with the Hebrew voice of the device (a trial; owner, 2026-12-31). Free, nothing leaves the device.
import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { C } from './ui';

const synth = () => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null);
const hebrew = () => (synth()?.getVoices() ?? []).filter((v) => /^(he|iw)\b/i.test(v.lang.replace('_', '-')));
/** What the voice reads: no punctuation; the short "o" (kamatz katan) as a plain "o", which every voice knows. */
export const spoken = (he: string) => he.replace(/[\u200e\u200f!?.,]/g, '').replace(/\u05c7/g, '\u05b9').trim();
let kept: SpeechSynthesisUtterance | null = null; // Safari stops a voice whose object is forgotten

export default function SayWord({ he }: { he: string }) {
  const [state, setState] = useState<'' | 'on' | 'none' | 'bad'>('');
  useEffect(() => { synth()?.getVoices(); setState(''); return () => { synth()?.cancel(); }; }, [he]); // some browsers load the voices only when asked
  const say = () => {
    const y = synth();
    if (!y) { setState('none'); return; }
    if (y.speaking || y.pending) y.cancel();
    const voices = hebrew(), u = new SpeechSynthesisUtterance(spoken(he));
    kept = u; u.lang = 'he-IL'; u.rate = 0.8;
    if (voices[0]) u.voice = voices[0];
    let started = false;
    u.onstart = () => { started = true; setState('on'); };
    u.onend = () => { if (kept === u) setState(started ? '' : 'bad'); };
    u.onerror = (x) => { if (kept === u && x.error !== 'canceled' && x.error !== 'interrupted') setState(hebrew().length ? 'bad' : 'none'); };
    y.speak(u);
    setTimeout(() => { if (!started && kept === u) setState(hebrew().length ? 'bad' : 'none'); }, 3000);
  };
  return (
    <View style={{ alignItems: 'center', gap: 4, marginBottom: 8 }}>
      <Pressable onPress={say} accessibilityRole="button" accessibilityLabel="Listen to the word" style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: 14, borderWidth: 1, borderColor: C.accent, borderRadius: 22, backgroundColor: state === 'on' ? '#E4E9F5' : '#fff' }}>
        <Text style={{ fontSize: 15, fontWeight: '700', color: C.accent }}>🔊 Listen</Text>
      </Pressable>
      {state === 'none' && <Text accessibilityRole="alert" style={note}>This device has no Hebrew voice here. On an iPad: Settings › Accessibility › Read & Speak (or Spoken Content) › Voices › Hebrew.</Text>}
      {state === 'bad' && <Text accessibilityRole="alert" style={note}>The voice did not start. Please tap again, or open the page in Safari.</Text>}
    </View>
  );
}
const note = { fontSize: 13, lineHeight: 18, color: '#B3261E', textAlign: 'center' as const, paddingHorizontal: 12 };
