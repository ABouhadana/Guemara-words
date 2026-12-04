import React, { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Button, C, Card, EnglishHtml, HebrewSentence, Loading, SourceNote, s } from '../components/ui';
import { getCommentary, getPage, Page } from '../lib/sefaria';
import { Profile } from '../lib/progress';
import { pageRefOf } from '../lib/prepare';

export default function ReaderScreen({ profile }: { profile: Profile }) {
  const ref = pageRefOf(profile);
  const [page, setPage] = useState<Page | null>(null);
  const [err, setErr] = useState('');
  const [comm, setComm] = useState<{ kind: 'Rashi' | 'Tosafot'; items: string[] } | null>(null);
  const [loadingComm, setLoadingComm] = useState(false);

  useEffect(() => {
    getPage(ref).then(setPage).catch((e) => setErr(String(e.message ?? e)));
  }, [ref]);

  const openComm = async (kind: 'Rashi' | 'Tosafot') => {
    setLoadingComm(true);
    try {
      setComm({ kind, items: await getCommentary(kind, ref) });
    } catch (e: any) {
      setComm({ kind, items: [`Erreur : ${e.message ?? e}`] });
    }
    setLoadingComm(false);
  };

  if (err) return <View style={s.center}><Text style={{ color: C.bad }}>{err}</Text></View>;
  if (!page) return <Loading message={`Chargement de ${ref} depuis Sefaria…`} />;

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>{ref}</Text>
      <View style={[s.row, { gap: 8 }]}>
        <Button title="Rashi" kind="secondary" onPress={() => openComm('Rashi')} style={{ flex: 1 }} />
        <Button title="Tosafot" kind="secondary" onPress={() => openComm('Tosafot')} style={{ flex: 1 }} />
      </View>
      {loadingComm && <Text style={s.muted}>Chargement…</Text>}
      {comm && (
        <Card>
          <View style={[s.row, { justifyContent: 'space-between' }]}>
            <Text style={s.h2}>{comm.kind}</Text>
            <Button title="Fermer" kind="ghost" onPress={() => setComm(null)} />
          </View>
          {comm.items.length === 0 && <Text style={s.muted}>Aucun commentaire sur cette page.</Text>}
          {comm.items.map((t, i) => (
            <View key={i} style={{ marginBottom: 10 }}>
              <HebrewSentence text={t} size={17} />
            </View>
          ))}
        </Card>
      )}
      {page.segments.map((seg) => (
        <Card key={seg.ref}>
          <Text style={s.muted}>{seg.ref}</Text>
          <HebrewSentence text={seg.he} size={20} />
          <EnglishHtml html={seg.enHtml} style={{ marginTop: 8 }} />
        </Card>
      ))}
      <SourceNote source={page.source} />
    </ScrollView>
  );
}
