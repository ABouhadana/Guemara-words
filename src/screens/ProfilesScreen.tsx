import React, { useEffect, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { Button, Card, s } from '../components/ui';
import { createProfile, listProfiles, Profile } from '../lib/progress';

export default function ProfilesScreen({ onSelect }: { onSelect: (p: Profile) => void }) {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [name, setName] = useState('');

  useEffect(() => {
    listProfiles().then(setProfiles);
  }, []);

  const add = async () => {
    if (!name.trim()) return;
    const p = await createProfile(name);
    onSelect(p);
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Text style={s.h1}>Gemara Vocabulary</Text>
      <Text style={[s.muted, { marginBottom: 16 }]}>Choose your profile or create one.</Text>
      {profiles.map((p) => (
        <Button key={p.id} title={p.name} kind="secondary" onPress={() => onSelect(p)} />
      ))}
      <Card style={{ marginTop: 16 }}>
        <Text style={s.h2}>New profile</Text>
        <TextInput
          style={s.input}
          placeholder="Your name (e.g. Alexandre)"
          value={name}
          onChangeText={setName}
          onSubmitEditing={add}
          autoCapitalize="words"
        />
        <View>
          <Button title="Sign in" onPress={add} disabled={!name.trim()} />
        </View>
      </Card>
    </ScrollView>
  );
}
