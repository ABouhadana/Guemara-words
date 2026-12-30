// Only on the owner's test copy: his answers stay in his browser, so he copies them from here and pastes them in the chat.
import React, { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { C } from './ui';
import type { Answers } from '../lib/general';
import { useCards, type CardAnswer } from '../lib/cards';

/** The confirmed cards (or "Do not keep"), with everything he changed. Of the long lists of sentences only the first one and the number: the rest is in our files. */
const cardsText = (answers: Record<string, CardAnswer>, done: string[]) => JSON.stringify({ cards: Object.fromEntries(done.map((n) => {
  const a = answers[n];
  const f = a.final as { meanings?: { sentences?: string[] }[] } | undefined;
  return [n, { ...a, final: f && { ...f, meanings: f.meanings?.map(({ sentences: x, ...m }) => ({ ...m, first: x?.[0], sentences: x?.length })) } }];
})) });

export default function CopyAnswers({ answers }: { answers: Answers }) {
  const { answers: cards } = useCards();
  const n = Object.values(answers.general).filter((a) => a.choice || a.comment?.trim()).length;
  const done = Object.keys(cards).filter((x) => cards[x].done);
  return (
    <>
      {done.length > 0 && <Copy title={`copy the ${done.length} confirmed card${done.length === 1 ? '' : 's'}`} sub={`Card ${done.join(', ')}`} text={cardsText(cards, done)} />}
      {n > 0 && <Copy title={`copy the ${n} general answers`} text={JSON.stringify({ general: answers.general, confirmed: answers.confirmed })} />}
    </>
  );
}

function Copy({ title, sub, text }: { title: string; sub?: string; text: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); }
  };
  return (
    <View style={{ gap: 6, padding: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#B26A00', borderRadius: 10, backgroundColor: '#FFF8EA' }}>
      <Pressable onPress={copy} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: '#7A4A00' }}>For Alexandre: {title}</Text>
        {!!sub && <Text style={{ fontSize: 14, color: '#7A4A00' }}>{sub}</Text>}
      </Pressable>
      {copied != null && <Text accessibilityLiveRegion="polite" style={{ fontSize: 14, lineHeight: 20, color: C.ink }}>{copied ? '✓ Copied. Now paste them in the chat.' : 'Copying did not work. Tap the text below, select all, copy it, and paste it in the chat.'}</Text>}
      {copied === false && <TextInput value={text} multiline selectTextOnFocus accessibilityLabel="The answers" style={{ height: 120, fontSize: 16, borderWidth: 1, borderColor: C.border, borderRadius: 8, padding: 8, backgroundColor: '#fff', color: C.ink }} />}
    </View>
  );
}
