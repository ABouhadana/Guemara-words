import React, { useEffect, useState } from 'react';
import { Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { Button, C, Card, s } from '../components/ui';
import { DEFAULT_SETTINGS, STUDENTS, loadSettings, saveSettings, Settings } from '../lib/settings';
import { clearCache } from '../lib/storage';
import { checkEditor, checkReviewer, REPO, resetEditor } from '../lib/corrections';

export default function SettingsScreen() {
  const [st, setSt] = useState<Settings>(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [cleared, setCleared] = useState('');
  const [editorMsg, setEditorMsg] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    loadSettings().then((x) => {
      setSt(x);
      if (STUDENTS && x.githubToken) checkEditor(x.githubToken).then(setEditorMsg);
    });
  }, []);

  const set = (patch: Partial<Settings>) => {
    setSt({ ...st, ...patch });
    setSaved(false);
  };

  if (!STUDENTS) return ( // only the reviewer's key while the students' screens are off
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Text style={s.h1}>Reviewer’s key</Text>
      <Text style={[s.muted, { marginBottom: 12 }]}>Enter it once on each device. It stays on this device.</Text>
      <TextInput style={s.input} accessibilityLabel="Reviewer’s key" placeholder="Key (github_pat_…)" value={st.githubToken ?? ''} onChangeText={(v) => { set({ githubToken: v }); setEditorMsg(null); }} autoCapitalize="none" autoCorrect={false} secureTextEntry />
      <Button title={busy ? 'Checking…' : 'Save and check'} disabled={busy || !st.githubToken?.trim()} onPress={async () => { setBusy(true); await saveSettings(st); resetEditor(); setEditorMsg(await checkReviewer(st.githubToken!)); setBusy(false); }} />
      {!!editorMsg?.message && <Text style={{ color: editorMsg.ok ? C.good : C.bad, marginTop: 6, fontSize: 15 }}>{editorMsg.ok ? '✓ ' : ''}{editorMsg.message}</Text>}
      {!!st.githubToken && <Button title="Remove the key from this device" kind="secondary" onPress={async () => { const next = { ...st, githubToken: '' }; setSt(next); await saveSettings(next); resetEditor(); setEditorMsg(null); }} />}
    </ScrollView>
  );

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
        <Text style={s.h2}>Editor mode (expert review)</Text>
        <Text style={s.muted}>
          For the app’s editor only. With a GitHub token that can write to {REPO}, this device can review the cards (✓ Right, ≈ Close, ✗ Wrong):
          the reviews are published for every user. Enter the token once on each of your devices (phone, iPad, computer).
        </Text>
        <Text style={[s.muted, { marginTop: 6 }]}>
          To create it: github.com → Settings → Developer settings → Fine-grained tokens → Generate new token; Repository access: only {REPO};
          Permissions: Contents → Read and write. Keep it in your password manager. If a device is lost, delete the token on GitHub.
        </Text>
        <Text style={[s.muted, { marginTop: 6 }]}>Each review is saved with the name of the profile in use, so you can see who reviewed what.</Text>
        <TextInput style={s.input} placeholder="GitHub token (github_pat_…)" value={st.githubToken ?? ''} onChangeText={(v) => { set({ githubToken: v }); setEditorMsg(null); }} autoCapitalize="none" autoCorrect={false} secureTextEntry />
        <View style={[s.row, { gap: 8 }]}>
          <Button
            title="Save and check"
            style={{ flex: 1 }}
            onPress={async () => {
              await saveSettings(st);
              resetEditor();
              setEditorMsg(st.githubToken?.trim() ? await checkEditor(st.githubToken) : { ok: false, message: 'Editor mode off.' });
            }}
          />
          {!!st.githubToken && (
            <Button
              title="Remove"
              kind="secondary"
              style={{ flex: 1 }}
              onPress={async () => {
                const next = { ...st, githubToken: '' };
                setSt(next);
                await saveSettings(next);
                resetEditor();
                setEditorMsg({ ok: false, message: 'Editor mode off on this device.' });
              }}
            />
          )}
        </View>
        {!!editorMsg?.message && <Text style={{ color: editorMsg.ok ? C.good : C.bad, marginTop: 6 }}>{editorMsg.ok ? '✓ ' : ''}{editorMsg.message}</Text>}
      </Card>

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
