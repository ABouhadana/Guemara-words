import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { C } from './ui';
import { flush, type SaveState } from '../lib/useAnswers';
import { flushCards } from '../lib/cards';

/** Says when the answers are not saved in the repository yet; nothing to read when all is well. */
export function SaveLine({ state, error }: { state: SaveState; error: string }) {
  if (state !== 'error') return null;
  return (
    <View accessibilityRole="alert" style={{ backgroundColor: C.warnSoft, borderWidth: 1, borderColor: '#D9A441', borderRadius: 10, padding: 10, gap: 6 }}>
      <Text style={{ fontSize: 14, lineHeight: 20, color: C.warnInk }}>Your answers are kept on this device, but they are not saved online yet. {error}</Text>
      <Pressable onPress={() => { flush(); flushCards(); }} accessibilityRole="button" style={{ alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center', borderWidth: 1, borderColor: C.accent, borderRadius: 8, backgroundColor: '#fff', paddingHorizontal: 12 }}>
        <Text style={{ fontSize: 14, fontWeight: '600', color: C.accent }}>Try again</Text>
      </Pressable>
    </View>
  );
}
