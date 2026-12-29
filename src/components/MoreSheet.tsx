// The window behind ⓘ: what is good to know about a word. The SAME window for students and for the reviewer ("Student's view"),
// so that the two can never differ (owner, 2026-12-29).
import React from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { C } from './ui';

export type MoreLine = { k: string; he?: string; en?: string };

export function MoreSheet({ word, lines, onClose, reviewer }: { word: string; lines: MoreLine[]; onClose: () => void; reviewer?: boolean }) {
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(31,36,48,0.45)' }}>
        <Pressable onPress={onClose} accessibilityLabel="Close" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} />
        {reviewer && <Text style={{ alignSelf: 'center', marginBottom: 8, backgroundColor: C.accent, color: '#fff', fontWeight: '700', fontSize: 13, borderRadius: 999, overflow: 'hidden', paddingHorizontal: 12, paddingVertical: 4 }}>Student’s view</Text>}
        <View accessibilityViewIsModal style={{ width: '100%', maxWidth: 560, maxHeight: '80%', backgroundColor: C.bg, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text accessibilityRole="header" style={{ flex: 1, fontSize: 19, fontWeight: '700', color: C.ink }}>More on {word}{'\u200e'}</Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 22, color: C.muted }}>✕</Text></Pressable>
          </View>
          <ScrollView style={{ flexGrow: 0 }}>
            {lines.map((x, i) => (
              <View key={i} style={{ paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: C.border, gap: 2 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: C.muted }}>{x.k}</Text>
                {!!x.he && <Text style={{ fontSize: 21, lineHeight: 32, color: C.ink, writingDirection: 'rtl', textAlign: 'left' }}>{x.he}</Text>}
                {!!x.en && <Text style={{ fontSize: 15, lineHeight: 21, color: C.ink }}>{x.en}</Text>}
              </View>
            ))}
            {!lines.length && <Text style={{ fontSize: 15, lineHeight: 21, color: C.ink, paddingVertical: 10 }}>Nothing is left: students see no ⓘ on this card.</Text>}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
