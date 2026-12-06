import React, { useEffect, useState } from 'react';
import { Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { Button, Card, s } from '../components/ui';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, Settings } from '../lib/settings';
import { clearCache } from '../lib/storage';

export default function SettingsScreen() {
  const [st, setSt] = useState<Settings>(DEFAULT_SETTINGS);
  const [saved, setSaved] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [cleared, setCleared] = useState('');

  useEffect(() => {
    loadSettings().then(setSt);
  }, []);

  const set = (patch: Partial<Settings>) => {
    setSt({ ...st, ...patch });
    setSaved(false);
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Text style={s.h1}>Settings</Text>
      <Text style={[s.muted, { marginBottom: 12 }]}>
        {Platform.OS === 'web'
          ? 'Keys stay in this browser, on this device. They are never in the code.'
          : 'Keys stay on this phone (secure keychain). They are never in the code.'}
      </Text>

      <Card>
        <Text style={s.h2}>Claude (Anthropic)</Text>
        <Text style={s.muted}>Used to grade typed answers (synonyms) and, for pages not prepared in advance, to find each word’s meaning in Sefaria’s English (checked word for word) and to choose the page words.</Text>
        <TextInput style={s.input} placeholder="Claude API key (sk-ant-…)" value={st.claudeKey} onChangeText={(v) => set({ claudeKey: v })} autoCapitalize="none" autoCorrect={false} secureTextEntry />
        <TextInput style={s.input} placeholder="Model" value={st.claudeModel} onChangeText={(v) => set({ claudeModel: v })} autoCapitalize="none" autoCorrect={false} />
      </Card>

      <Card>
        <Text style={s.h2}>French translation (optional)</Text>
        {Platform.OS === 'web' && <Text style={s.muted}>In a browser, use Google (DeepL refuses calls from a web page).</Text>}
        <View style={[s.row, { gap: 8 }]}>
          <Button title="DeepL" kind={st.translator === 'deepl' ? 'primary' : 'secondary'} onPress={() => set({ translator: 'deepl' })} style={{ flex: 1 }} />
          <Button title="Google" kind={st.translator === 'google' ? 'primary' : 'secondary'} onPress={() => set({ translator: 'google' })} style={{ flex: 1 }} />
        </View>
        {st.translator === 'deepl' ? (
          <TextInput style={s.input} placeholder="DeepL API key (free keys end in :fx)" value={st.deeplKey} onChangeText={(v) => set({ deeplKey: v })} autoCapitalize="none" autoCorrect={false} secureTextEntry />
        ) : (
          <TextInput style={s.input} placeholder="Google Cloud Translation API key" value={st.googleKey} onChangeText={(v) => set({ googleKey: v })} autoCapitalize="none" autoCorrect={false} secureTextEntry />
        )}
      </Card>

      <Button
        title={saved ? 'Saved ✓' : 'Save'}
        onPress={async () => {
          await saveSettings(st);
          setSaved(true);
        }}
      />

      <Card style={{ marginTop: 16 }}>
        <Text style={s.h2}>Cache</Text>
        <Text style={s.muted}>Everything from Sefaria and the translations is kept on the device so the calls are not repeated.</Text>
        <Button
          title={confirmClear ? 'Confirm: clear the cache' : 'Clear the cache'}
          kind="secondary"
          onPress={async () => {
            if (!confirmClear) return setConfirmClear(true);
            const n = await clearCache();
            setConfirmClear(false);
            setCleared(`${n} items deleted (profiles and progress kept).`);
          }}
        />
        {!!cleared && <Text style={s.muted}>{cleared}</Text>}
      </Card>

      <Text style={[s.muted, { fontSize: 12, marginTop: 12 }]}>
        Texts and English translation: Sefaria.org (The William Davidson Talmud, Koren–Steinsaltz), CC-BY-NC license — personal, non-commercial use.
      </Text>
    </ScrollView>
  );
}
