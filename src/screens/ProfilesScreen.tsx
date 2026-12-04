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
      <Text style={s.h1}>Vocabulaire de la Guémara</Text>
      <Text style={[s.muted, { marginBottom: 16 }]}>Choisissez votre profil ou créez-en un.</Text>
      {profiles.map((p) => (
        <Button key={p.id} title={p.name} kind="secondary" onPress={() => onSelect(p)} />
      ))}
      <Card style={{ marginTop: 16 }}>
        <Text style={s.h2}>Nouveau profil</Text>
        <TextInput
          style={s.input}
          placeholder="Votre nom (ex. Alexandre)"
          value={name}
          onChangeText={setName}
          onSubmitEditing={add}
          autoCapitalize="words"
        />
        <View>
          <Button title="Se connecter" onPress={add} disabled={!name.trim()} />
        </View>
      </Card>
    </ScrollView>
  );
}
