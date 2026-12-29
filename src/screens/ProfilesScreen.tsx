import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Button, C, Card, s } from '../components/ui';
import { createProfile, deleteProfile, listProfiles, Profile, resetProfileData } from '../lib/progress';
import { STUDENTS } from '../lib/settings';

type Ask = { id: string; what: 'reset' | 'delete' } | null;

export default function ProfilesScreen({ onSelect }: { onSelect: (p: Profile) => void }) {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [name, setName] = useState('');
  const [manage, setManage] = useState(false);
  const [ask, setAsk] = useState<Ask>(null);
  const [done, setDone] = useState('');

  const reload = () => listProfiles().then(setProfiles);
  useEffect(() => {
    reload();
  }, []);

  const add = async () => {
    if (!name.trim()) return;
    const p = await createProfile(name);
    onSelect(p);
  };

  const confirm = async (p: Profile) => {
    if (!ask) return;
    if (ask.what === 'delete') {
      await deleteProfile(p.id);
      setDone(`${p.name} was deleted.`);
    } else {
      await resetProfileData(p.id);
      setDone(`${p.name}'s history was reset: progress, scores and tests start again from zero.`);
    }
    setAsk(null);
    reload();
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Text style={s.h1}>Gemara Vocabulary</Text>
      <Text style={[s.muted, { marginBottom: 16 }]}>{manage ? 'Reset or delete profiles on this device.' : 'Choose your profile or create one.'}</Text>
      {!!done && <Text style={[s.body, { color: C.good, fontWeight: '700', marginBottom: 8 }]}>✓ {done}</Text>}

      {profiles.map((p) =>
        !manage ? (
          <Button key={p.id} title={p.name} kind="secondary" onPress={() => onSelect(p)} />
        ) : (
          <Card key={p.id} style={{ marginBottom: 8 }}>
            <Text style={[s.body, { fontWeight: '700' }]}>{p.name}</Text>
            {ask?.id === p.id ? (
              <View style={{ marginTop: 8 }}>
                <Text style={[s.body, { color: C.bad }]}>
                  {ask.what === 'delete'
                    ? `Delete ${p.name} and all of ${p.name}'s progress on this device?`
                    : `Erase all of ${p.name}'s progress, scores and test history? The profile stays.`}
                </Text>
                <View style={[s.row, { gap: 8 }]}>
                  <Button title={ask.what === 'delete' ? 'Yes, delete' : 'Yes, reset'} onPress={() => confirm(p)} style={{ flex: 1, backgroundColor: C.bad }} />
                  <Button title="Cancel" kind="secondary" onPress={() => setAsk(null)} style={{ flex: 1 }} />
                </View>
              </View>
            ) : (
              <View style={[s.row, { gap: 8 }]}>
                <Button title="Reset history" kind="secondary" onPress={() => { setDone(''); setAsk({ id: p.id, what: 'reset' }); }} style={{ flex: 1 }} />
                <Button title="Delete" kind="secondary" onPress={() => { setDone(''); setAsk({ id: p.id, what: 'delete' }); }} style={{ flex: 1, borderColor: C.bad }} textColor={C.bad} />
              </View>
            )}
          </Card>
        ),
      )}

      {STUDENTS && profiles.length > 0 && (
        <Pressable onPress={() => { setManage(!manage); setAsk(null); setDone(''); }} hitSlop={10} style={{ alignSelf: 'center', padding: 10 }}>
          <Text style={s.link}>{manage ? 'Done' : 'Manage profiles'}</Text>
        </Pressable>
      )}

      {!manage && (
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
      )}
    </ScrollView>
  );
}
