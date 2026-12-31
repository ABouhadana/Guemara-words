// Only on the owner's test copy (a trial; owner, 2026-12-31): three voices say the word of the card.
// 👩 the Hebrew voice of the device; 👨 1 and 👨 2 (deeper): recordings made before with a free computer voice (private file voice.json: voice -> card -> mp3). Nothing leaves the device.
import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { C } from './ui';
import { readPrivate } from '../lib/privateData';

const synth = () => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null);
const hebrew = () => (synth()?.getVoices() ?? []).filter((v) => /^(he|iw)\b/i.test(v.lang.replace('_', '-')));
/** What the voice reads: no punctuation; the short "o" (kamatz katan) as a plain "o", which every voice knows. */
export const spoken = (he: string) => he.replace(/[\u200e\u200f!?.,]/g, '').replace(/\u05c7/g, '\u05b9').trim();
let kept: SpeechSynthesisUtterance | null = null; // Safari stops a voice whose object is forgotten

let men: Record<string, Record<string, string>> | null = null; // loaded before the tap: Safari plays only what starts at once
let man: HTMLAudioElement | null = null;

export default function SayWord({ n, he }: { n: string; he: string }) {
  const [state, setState] = useState<'' | 'on' | '1' | '2' | 'none' | 'bad' | 'noman'>('');
  const [, loaded] = useState(!!men);
  useEffect(() => { if (!men) readPrivate<Record<string, Record<string, string>>>('voice.json').then((x) => { men = x; loaded(true); }).catch(() => {}); }, []);
  const quiet = () => { kept = null; synth()?.cancel(); if (man) { man.onended = null; man.pause(); man = null; } };
  const sayMan = (v: '1' | '2') => {
    quiet();
    const mp3 = men?.[v]?.[n];
    if (!mp3) { setState('noman'); return; }
    const a = new Audio(`data:audio/mpeg;base64,${mp3}`);
    man = a; setState(v);
    a.onended = () => { if (man === a) setState(''); };
    a.play().catch(() => { if (man === a) setState('noman'); });
  };
  useEffect(() => { synth()?.getVoices(); setState(''); return quiet; }, [he]); // some browsers load the voices only when asked
  const say = () => {
    const y = synth();
    if (!y) { setState('none'); return; }
    quiet();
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
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {([['👩', 'Listen: woman’s voice', say, 'on'], ['👨 1', 'Listen: man’s voice 1', () => sayMan('1'), '1'], ['👨 2', 'Listen: man’s voice 2', () => sayMan('2'), '2']] as const).map(([icon, name, go, on]) => (
          <Pressable key={on} onPress={go} accessibilityRole="button" accessibilityLabel={name} style={{ minHeight: 44, minWidth: 64, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: C.accent, borderRadius: 22, backgroundColor: state === on ? '#E4E9F5' : '#fff' }}>
            <Text style={{ fontSize: 18 }}>🔊 {icon}</Text>
          </Pressable>
        ))}
      </View>
      {state === 'none' && <Text accessibilityRole="alert" style={note}>This device has no Hebrew voice here. On an iPad: Settings › Accessibility › Read & Speak (or Spoken Content) › Voices › Hebrew.</Text>}
      {state === 'noman' && <Text accessibilityRole="alert" style={note}>The man’s voice did not start. Please wait a moment and tap again.</Text>}
      {state === 'bad' && <Text accessibilityRole="alert" style={note}>The voice did not start. Please tap again, or open the page in Safari.</Text>}
    </View>
  );
}
const note = { fontSize: 13, lineHeight: 18, color: '#B3261E', textAlign: 'center' as const, paddingHorizontal: 12 };
