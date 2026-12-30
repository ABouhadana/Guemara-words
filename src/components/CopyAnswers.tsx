// Only on the owner's test copy: his answers stay in his browser, so he copies them from here and pastes them in the chat.
import React, { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { C } from './ui';
import type { Answers } from '../lib/general';

export default function CopyAnswers({ answers }: { answers: Answers }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const n = Object.values(answers.general).filter((a) => a.choice || a.comment?.trim()).length;
  if (!n) return null;
  const text = JSON.stringify({ general: answers.general, confirmed: answers.confirmed });
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); }
  };
  return (
    <View style={{ gap: 6, padding: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#B26A00', borderRadius: 10, backgroundColor: '#FFF8EA' }}>
      <Pressable onPress={copy} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: '#7A4A00' }}>For Alexandre: copy the {n} answers</Text>
      </Pressable>
      {copied != null && <Text accessibilityLiveRegion="polite" style={{ fontSize: 14, lineHeight: 20, color: C.ink }}>{copied ? '✓ Copied. Now paste them in the chat.' : 'Copying did not work. Tap the text below, select all, copy it, and paste it in the chat.'}</Text>}
      {copied === false && <TextInput value={text} multiline selectTextOnFocus accessibilityLabel="The answers" style={{ height: 120, fontSize: 16, borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 8, backgroundColor: '#fff', color: C.ink }} />}
    </View>
  );
}
