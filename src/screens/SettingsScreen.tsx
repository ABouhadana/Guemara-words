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
      <Text style={s.h1}>Réglages</Text>
      <Text style={[s.muted, { marginBottom: 12 }]}>
        {Platform.OS === 'web'
          ? 'Les clés restent dans ce navigateur, sur cet appareil. Elles ne sont jamais dans le code.'
          : 'Les clés restent sur ce téléphone (trousseau sécurisé). Elles ne sont jamais dans le code.'}
      </Text>

      <Card>
        <Text style={s.h2}>Claude (Anthropic)</Text>
        <Text style={s.muted}>Sert à repérer, dans l’anglais de Sefaria, les mots qui traduisent chaque mot araméen (vérifiés mot pour mot), à choisir les mots de la page et à juger les synonymes.</Text>
        <TextInput style={s.input} placeholder="Clé API Claude (sk-ant-…)" value={st.claudeKey} onChangeText={(v) => set({ claudeKey: v })} autoCapitalize="none" autoCorrect={false} secureTextEntry />
        <TextInput style={s.input} placeholder="Modèle" value={st.claudeModel} onChangeText={(v) => set({ claudeModel: v })} autoCapitalize="none" autoCorrect={false} />
      </Card>

      <Card>
        <Text style={s.h2}>Traduction française</Text>
        {Platform.OS === 'web' && <Text style={s.muted}>Dans le navigateur, utilisez Google (DeepL refuse les appels depuis une page web).</Text>}
        <View style={[s.row, { gap: 8 }]}>
          <Button title="DeepL" kind={st.translator === 'deepl' ? 'primary' : 'secondary'} onPress={() => set({ translator: 'deepl' })} style={{ flex: 1 }} />
          <Button title="Google" kind={st.translator === 'google' ? 'primary' : 'secondary'} onPress={() => set({ translator: 'google' })} style={{ flex: 1 }} />
        </View>
        {st.translator === 'deepl' ? (
          <TextInput style={s.input} placeholder="Clé API DeepL (les clés gratuites finissent par :fx)" value={st.deeplKey} onChangeText={(v) => set({ deeplKey: v })} autoCapitalize="none" autoCorrect={false} secureTextEntry />
        ) : (
          <TextInput style={s.input} placeholder="Clé API Google Cloud Translation" value={st.googleKey} onChangeText={(v) => set({ googleKey: v })} autoCapitalize="none" autoCorrect={false} secureTextEntry />
        )}
      </Card>

      <Button
        title={saved ? 'Enregistré ✓' : 'Enregistrer'}
        onPress={async () => {
          await saveSettings(st);
          setSaved(true);
        }}
      />

      <Card style={{ marginTop: 16 }}>
        <Text style={s.h2}>Cache</Text>
        <Text style={s.muted}>Tout ce qui vient de Sefaria et des traductions est gardé sur le téléphone pour ne pas refaire les appels.</Text>
        <Button
          title={confirmClear ? 'Confirmer : vider le cache' : 'Vider le cache'}
          kind="secondary"
          onPress={async () => {
            if (!confirmClear) return setConfirmClear(true);
            const n = await clearCache();
            setConfirmClear(false);
            setCleared(`${n} éléments supprimés (profils et progrès conservés).`);
          }}
        />
        {!!cleared && <Text style={s.muted}>{cleared}</Text>}
      </Card>

      <Text style={[s.muted, { fontSize: 12, marginTop: 12 }]}>
        Textes et traduction anglaise : Sefaria.org (The William Davidson Talmud, Koren–Steinsaltz), licence CC-BY-NC — usage personnel, non commercial.
      </Text>
    </ScrollView>
  );
}
