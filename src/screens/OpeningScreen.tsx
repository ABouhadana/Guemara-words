import React, { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { GOLD_INK, Logo, NAVY, Ornament, SERIF, SOURCES } from '../components/brand';

/** Opening screen (poster frame), shown briefly when the app starts. Tap to skip. */
export default function OpeningScreen({ onDone, ms = 2200 }: { onDone: () => void; ms?: number }) {
  useEffect(() => {
    const t = setTimeout(onDone, ms);
    return () => clearTimeout(t);
  }, [onDone, ms]);

  return (
    <Pressable onPress={onDone} accessibilityRole="button" accessibilityLabel="Open the app" style={{ flex: 1, backgroundColor: '#FFFFFF', padding: 18 }}>
      <View style={{ flex: 1, borderWidth: 3, borderColor: NAVY, borderRadius: 6, padding: 6 }}>
        <View style={{ flex: 1, borderWidth: 1, borderColor: NAVY, borderRadius: 3, alignItems: 'center', justifyContent: 'center', gap: 18, paddingVertical: 20, paddingHorizontal: 12 }}>
          <Logo width={150} />
          <Text style={{ fontFamily: SERIF, fontSize: 22, fontWeight: '700', letterSpacing: 1, color: NAVY }}>ATERET TORAH</Text>
          <Ornament width={100} size={9} />
          <Text style={{ fontFamily: SERIF, fontSize: 44, fontWeight: '700', color: NAVY }}>GUEMARA</Text>
          <Text style={{ fontFamily: SERIF, fontSize: 18, fontWeight: '700', color: GOLD_INK, textAlign: 'center' }}>Daily Gemara vocabulary</Text>
          <Ornament width={100} size={9} />
          <View style={{ marginTop: 28, alignItems: 'center', gap: 6 }}>
            <Text style={{ fontSize: 12, letterSpacing: 1, color: '#4A5470' }}>SOURCES</Text>
            <Text style={{ fontFamily: SERIF, fontSize: 13, lineHeight: 21, color: NAVY, textAlign: 'center' }}>{SOURCES.join('\n')}</Text>
          </View>
        </View>
      </View>
    </Pressable>
  );
}
