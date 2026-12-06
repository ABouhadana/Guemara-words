import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { C, s } from '../components/ui';
import { pagesOf, Tractate, TRACTATES } from '../data/tractates';
import { Profile, updateProfile } from '../lib/progress';

export default function PagePickerScreen({ profile, onDone }: { profile: Profile; onDone: (p: Profile) => void }) {
  const [tractate, setTractate] = useState<Tractate | null>(null);
  const pages = useMemo(() => (tractate ? pagesOf(tractate) : []), [tractate]);

  const choose = async (daf: string) => {
    const p = { ...profile, page: { tractate: tractate!.sefaria, daf } };
    await updateProfile(p);
    onDone(p);
  };

  if (!tractate) {
    return (
      <FlatList
        key="tractates"
        style={s.screen}
        contentContainerStyle={s.pad}
        data={TRACTATES}
        keyExtractor={(t) => t.sefaria}
        ListHeaderComponent={<Text style={s.h2}>Choose a tractate</Text>}
        renderItem={({ item }) => (
          <Pressable onPress={() => setTractate(item)} style={[s.card, { paddingVertical: 12 }]}>
            <Text style={[s.body, item.sefaria === profile.page.tractate && { color: C.accent, fontWeight: '700' }]}>
              {item.sefaria}
            </Text>
            <Text style={s.muted}>{item.first} – {item.last}</Text>
          </Pressable>
        )}
      />
    );
  }

  return (
    <FlatList
      key={`pages-${tractate.sefaria}`}
      style={s.screen}
      contentContainerStyle={s.pad}
      data={pages}
      numColumns={4}
      keyExtractor={(d) => d}
      ListHeaderComponent={
        <View>
          <Pressable onPress={() => setTractate(null)}>
            <Text style={{ color: C.accent, marginBottom: 8 }}>‹ Tractates</Text>
          </Pressable>
          <Text style={s.h2}>{tractate.sefaria}: choose a page</Text>
        </View>
      }
      renderItem={({ item }) => {
        const current = tractate.sefaria === profile.page.tractate && item === profile.page.daf;
        return (
          <Pressable
            onPress={() => choose(item)}
            style={{
              flex: 1, margin: 4, paddingVertical: 12, borderRadius: 10, alignItems: 'center',
              backgroundColor: current ? C.accent : C.card, borderWidth: 1, borderColor: C.border,
            }}
          >
            <Text style={{ color: current ? '#fff' : C.ink, fontSize: 16 }}>{item}</Text>
          </Pressable>
        );
      }}
    />
  );
}
