// Look up a word (home screen): the same search as the reviewer's (Aramaic, English or N°, Core words and daf terms);
// a result opens on the learning card, alone, without counting as a test. Editors get the ✎ Edit pill on the card.
import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { C, Card, WordCard, cap, s } from '../components/ui';
import {
  LEXICON, LEX_BY_N, LexDecisions, LexEvidence, LexInfo, LexSources, isDecided, lexEntry, lexEvidence, lexInfo, lexSources, loadDecisions,
} from '../lib/lexicon';
import { Reviews, editorToken, loadReviews, stillValid } from '../lib/corrections';
import { DafTerm, Target, dafCatalog, dafView, pageOfRef, validatedIndex } from '../lib/edit';
import { preparedPage } from '../lib/prepared';
import { normWord } from '../lib/hebrew';
import type { WordEntry } from '../lib/words';
import { EditCard, Saved } from './EditCard';
import { DictionarySheet } from './LexPanels';

type Data = { decisions: LexDecisions; reviews: Reviews; info: Record<string, LexInfo> };
type Hit = { id: string; kind: 'core' | 'daf'; he: string; en: string; reviewed: boolean; n?: number; ref?: string; raw?: WordEntry };
type EditData = Data & { sources: Record<string, LexSources>; evidence: Record<string, LexEvidence> };

let lastQuery = ''; // kept when coming back from a card

/** The learning card of a Core word; a word not reviewed yet is shown with the Lexique's meaning. */
function coreCard(n: number, d: Data): WordEntry | null {
  const w = LEX_BY_N.get(n);
  if (!w) return null;
  const done = lexEntry(w, d.info[n], d.decisions[n]);
  if (done) return done;
  const raw = lexEntry(w, d.info[n], { status: 'confirmed', checked: w.en, date: '' });
  return raw ? { ...raw, reviewed: undefined, mark: 'unreviewed', alts: undefined } : null;
}

export default function WordLookup() {
  const [q, setQ] = useState(lastQuery);
  const [want, setWant] = useState(!!lastQuery);
  const [data, setData] = useState<Data | null>(null);
  const [catalog, setCatalog] = useState<DafTerm[] | null>(null);
  const [editor, setEditor] = useState<string | null>(null);
  const [evidence, setEvidence] = useState<Record<string, LexEvidence>>({});
  const [card, setCard] = useState<{ hit: Hit; e: WordEntry } | null>(null);
  const [dict, setDict] = useState(false);
  const [editing, setEditing] = useState<{ target: Target; data: EditData } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { editorToken().then(setEditor).catch(() => setEditor(null)); }, []);
  useEffect(() => {
    if (!want || data) return;
    Promise.all([loadDecisions(), loadReviews(), lexInfo()]).then(([decisions, reviews, info]) => setData({ decisions, reviews, info })).catch(() => undefined);
    dafCatalog().then(setCatalog).catch(() => setCatalog([]));
    lexEvidence().then(setEvidence).catch(() => undefined);
  }, [want, data]);

  const validated = useMemo(() => (data ? validatedIndex(data.decisions, data.reviews) : new Map()), [data]);
  const hits: Hit[] = useMemo(() => {
    if (!data) return [];
    const core = LEXICON.map((w) => {
      const d = data.decisions[w.n];
      const reviewed = isDecided(w, d);
      return { id: `lx:${w.n}`, kind: 'core' as const, he: w.he, en: reviewed && d!.status === 'changed' && d!.meaning ? d!.meaning : w.en, reviewed, n: w.n };
    });
    const daf = (catalog ?? []).map(({ key, e }) => {
      const view = dafView(e, data.reviews, validated);
      return { id: `dt:${key}`, kind: 'daf' as const, he: e.he, en: view.meaningEn, reviewed: stillValid(e, data.reviews[key]), ref: e.ref, raw: e };
    });
    return [...core, ...daf];
  }, [data, catalog, validated]);

  const results = useMemo(() => {
    const t = q.trim();
    if (!t) return [];
    const heQ = normWord(t);
    const enQ = t.toLowerCase();
    const num = /^\d+$/.test(t) ? Number(t) : null;
    return hits.filter((it) => (num != null ? it.n === num : (heQ && normWord(it.he).includes(heQ)) || it.en.toLowerCase().includes(enQ))).slice(0, 40);
  }, [q, hits]);

  const cardOf = (hit: Hit, d: Data): WordEntry | null =>
    hit.kind === 'core' ? coreCard(hit.n!, d) : dafView(hit.raw!, d.reviews, validatedIndex(d.decisions, d.reviews));
  const open = (hit: Hit) => {
    if (!data) return;
    const e = cardOf(hit, data);
    if (e) setCard({ hit, e });
  };

  // ---------- ✎ Edit (editors): the same edit card as in a lesson, then back to the card ----------
  const openEdit = async () => {
    if (!editor || !card) return;
    setBusy(true);
    try {
      const [decisions, reviews, info, sources, ev] = await Promise.all([loadDecisions(true), loadReviews(), lexInfo(), lexSources(), lexEvidence()]);
      let target: Target;
      if (card.hit.kind === 'core') target = { kind: 'core', n: card.hit.n! };
      else {
        const e = card.hit.raw!;
        const page = await preparedPage(pageOfRef(e.ref)).catch(() => null);
        target = { kind: 'daf', e: page?.page.find((x) => x.id === e.id) ?? e };
      }
      setEditing({ target, data: { decisions, reviews, info, sources, evidence: ev } });
    } finally {
      setBusy(false);
    }
  };
  const closeEdit = () => {
    if (!editing || !card) return;
    const d: Data = { decisions: editing.data.decisions, reviews: editing.data.reviews, info: editing.data.info };
    setEditing(null);
    setData(d);
    const e = cardOf(card.hit, d);
    if (e) setCard({ hit: card.hit, e });
  };

  const tag = (it: Hit) => (it.reviewed ? '✓ Reviewed' : 'Not reviewed yet');
  return (
    <Card>
      <Text style={[s.label, { marginTop: 0, color: C.accent, fontWeight: '700' }]}>Look up a word</Text>
      <TextInput value={q} onChangeText={(v) => { lastQuery = v; setQ(v); setWant(true); }} onFocus={() => setWant(true)}
        placeholder="Search: Aramaic, English or N°" placeholderTextColor={C.muted} autoCorrect={false} autoCapitalize="none"
        style={[s.input, { marginVertical: 0, marginTop: 6, backgroundColor: '#fff' }]} />
      {!!q.trim() && (
        <View style={{ marginTop: 8, borderWidth: 1, borderColor: C.border, borderRadius: 12, overflow: 'hidden' }}>
          {!data && <Text style={[s.muted, { padding: 12, fontSize: 13 }]}>Loading the words…</Text>}
          {!!data && !catalog && <Text style={[s.muted, { padding: 12, fontSize: 13 }]}>Loading the daf terms too…</Text>}
          {results.map((it, i) => (
            <Pressable key={it.id} onPress={() => open(it)} style={({ pressed }) => ({ paddingVertical: 10, paddingHorizontal: 12, borderTopWidth: i || !catalog ? 1 : 0, borderTopColor: C.border, backgroundColor: pressed ? C.accentSoft : '#fff', gap: 2 })}>
              <View style={[s.row, { justifyContent: 'space-between', gap: 8 }]}>
                <Text style={{ fontSize: 20, color: C.ink, flexShrink: 1 }}>{it.he}</Text>
                {!!editor && <Text style={{ fontSize: 11, fontWeight: '700', color: it.reviewed ? C.goodInk : C.muted }}>{tag(it)}</Text>}
              </View>
              <Text style={[s.muted, { fontSize: 13 }]}>{it.kind === 'core' ? `N° ${it.n} · ` : 'Daf term · '}{cap(it.en)}{it.kind === 'daf' ? ` · ${it.ref}` : ''}</Text>
            </Pressable>
          ))}
          {!!data && !!catalog && !results.length && <Text style={[s.muted, { padding: 12 }]}>No word found.</Text>}
        </View>
      )}

      {card && (
        <Modal visible animationType="slide" onRequestClose={() => setCard(null)}>
          <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: Platform.OS === 'ios' ? 44 : 0 }}>
            <ScrollView contentContainerStyle={s.pad}>
              <View style={[s.row, { justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }]}>
                <Pressable onPress={() => setCard(null)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', paddingRight: 12 }}>
                  <Text style={{ color: C.accent, fontSize: 16, fontWeight: '600' }}>‹ Back to search</Text>
                </Pressable>
                <Text style={[s.muted, { fontSize: 13 }]}>{card.hit.kind === 'core' ? `★ Core · N° ${card.hit.n}` : 'Daf term'}</Text>
              </View>
              {card.hit.kind === 'core' && !card.hit.reviewed && (
                <Text style={[s.muted, { fontSize: 13, marginBottom: 8 }]}>Not reviewed yet: the meaning is the Lexique’s.</Text>
              )}
              <WordCard key={card.e.id + card.e.meaningEn} e={card.e} onEdit={editor ? openEdit : undefined}
                dictionary={card.e.coreN != null && card.hit.kind === 'core' && (evidence[card.e.coreN]?.frank?.length || evidence[card.e.coreN]?.jas) ? () => setDict(true) : undefined} />
              {busy && <Text style={[s.muted, { textAlign: 'center' }]}>Opening the edit card…</Text>}
            </ScrollView>
            {dict && card.e.coreN != null && evidence[card.e.coreN] && <DictionarySheet ev={evidence[card.e.coreN]} word={card.e.he} onClose={() => setDict(false)} />}
            {editing && editor && (
              <Modal visible animationType="slide" onRequestClose={closeEdit}>
                <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: Platform.OS === 'ios' ? 44 : 0 }}>
                  <EditCard
                    target={editing.target}
                    token={editor}
                    decisions={editing.data.decisions}
                    reviews={editing.data.reviews}
                    validated={validatedIndex(editing.data.decisions, editing.data.reviews)}
                    info={editing.target.kind === 'core' ? editing.data.info[editing.target.n] : undefined}
                    src={editing.target.kind === 'core' ? editing.data.sources[editing.target.n] : undefined}
                    ev={editing.target.kind === 'core' ? editing.data.evidence[editing.target.n] : undefined}
                    top={<Text style={[s.muted, { textAlign: 'center' }]}>Edit · back to the card after</Text>}
                    nextText="then back to the card"
                    modal
                    onSaved={(x: Saved) => setEditing((cur) => (cur ? { ...cur, data: { ...cur.data, ...(x.decisions ? { decisions: x.decisions } : {}), ...(x.reviews ? { reviews: x.reviews } : {}) } } : cur))}
                    onSkip={closeEdit}
                    onConfirmed={closeEdit}
                  />
                </View>
              </Modal>
            )}
          </View>
        </Modal>
      )}
    </Card>
  );
}
