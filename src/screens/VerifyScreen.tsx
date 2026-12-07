import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Button, C, Card, Loading, ReviewBox, WordCard, s } from '../components/ui';
import { editorToken, loadReviews, ReviewEntry, reviewKey, Reviews, stillValid } from '../lib/corrections';
import { preparedIndex, preparedMaster, preparedPage } from '../lib/prepared';
import type { WordEntry } from '../lib/words';

/** The pages of the accuracy test: the reference sample is drawn from them. */
const SAMPLE_PAGES = [
  'Beitzah 12a', 'Beitzah 12b', 'Beitzah 13a', 'Beitzah 13b', 'Beitzah 14a', 'Beitzah 16a',
  'Beitzah 17a', 'Beitzah 20b', 'Beitzah 31a', 'Berakhot 7a', 'Berakhot 20b', 'Berakhot 52b',
];
const SAMPLE_SIZE = 100;

type SetName = 'sample' | 'core' | string; // string: a page ref
type Filter = 'all' | 'todo' | 'doubt' | 'done' | 'changed';
const FILTERS: [Filter, string][] = [['all', 'All'], ['todo', 'To review'], ['doubt', '⚠ Doubts'], ['done', 'Reviewed'], ['changed', '⟳ Changed']];

/** A stable pseudo-random order (the same sample every time, spread over the pages). */
const hash = (x: string) => {
  let h = 2166136261;
  for (let i = 0; i < x.length; i++) h = Math.imul(h ^ x.charCodeAt(i), 16777619);
  return h >>> 0;
};
const doubtful = (e: WordEntry) => (e.warn ?? []).some((w) => w !== 'ctx' && w !== 'phrase');
const status = (e: WordEntry, r?: ReviewEntry) => (!r ? 'todo' : stillValid(e, r) ? 'done' : 'changed');

/** Verification mode (editor only): go through the cards and give each one a verdict; the score measures accuracy. */
export default function VerifyScreen() {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [reviews, setReviews] = useState<Reviews>({});
  const [pages, setPages] = useState<string[]>([]);
  const [set, setSet] = useState<SetName>('sample');
  const [cards, setCards] = useState<WordEntry[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [keys, setKeys] = useState<string[]>([]); // the filtered list, fixed until the filter changes
  const [i, setI] = useState(0);
  const [pickPage, setPickPage] = useState(false);
  const [msg, setMsg] = useState('Loading…');

  useEffect(() => {
    editorToken().then(setToken);
    loadReviews().then(setReviews);
    preparedIndex().then((p) => setPages([...p].sort()));
  }, []);

  // the cards of the chosen set
  useEffect(() => {
    let live = true;
    setCards(null);
    (async () => {
      let list: WordEntry[] = [];
      if (set === 'core') {
        setMsg('Loading the core words…');
        list = Object.values(await preparedMaster()).sort((a, b) => Number(a.id.slice(2)) - Number(b.id.slice(2)));
      } else {
        const refs = set === 'sample' ? SAMPLE_PAGES : [set];
        for (const ref of refs) {
          setMsg(`Loading ${ref}…`);
          const p = await preparedPage(ref);
          if (p) list.push(...p.master, ...p.page);
        }
        const seen = new Set<string>();
        list = list.filter((e) => !seen.has(reviewKey(e)) && !!seen.add(reviewKey(e)));
        if (set === 'sample') list = list.sort((a, b) => hash(reviewKey(a)) - hash(reviewKey(b))).slice(0, SAMPLE_SIZE);
      }
      if (live) setCards(list);
    })();
    return () => {
      live = false;
    };
  }, [set]);

  const byKey = useMemo(() => new Map((cards ?? []).map((e) => [reviewKey(e), e])), [cards]);
  const pick = (f: Filter, list = cards ?? [], r = reviews) =>
    list
      .filter((e) => {
        const st = status(e, r[reviewKey(e)]);
        return f === 'all' || (f === 'doubt' ? doubtful(e) : st === f);
      })
      .map(reviewKey);
  useEffect(() => {
    setKeys(pick(filter));
    setI(0);
  }, [cards, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  if (token === undefined) return <Loading message="Checking editor mode…" />;
  if (!token) {
    return (
      <View style={s.center}>
        <Text style={[s.body, { textAlign: 'center' }]}>Editor mode is off on this device. Enter your GitHub token in Settings → Editor mode.</Text>
      </View>
    );
  }

  // score of the whole set (all filters)
  const all = cards ?? [];
  const rev = all.map((e) => ({ e, r: reviews[reviewKey(e)] })).filter((x) => x.r && stillValid(x.e, x.r));
  const n = (v: string) => rev.filter((x) => x.r!.verdict === v).length;
  const pct = (k: number) => (rev.length ? `${Math.round((100 * k) / rev.length)}%` : '—');
  const changed = all.filter((e) => status(e, reviews[reviewKey(e)]) === 'changed').length;

  const e = keys[i] ? byKey.get(keys[i]) : undefined;
  const nextTodo = () => {
    for (let k = i + 1; k < keys.length; k++) {
      const x = byKey.get(keys[k]);
      if (x && status(x, reviews[keys[k]]) !== 'done') return setI(k);
    }
    setI(Math.min(i + 1, keys.length - 1));
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
      <Text style={s.h1}>Verify translations</Text>
      <Text style={[s.muted, { marginBottom: 8 }]}>Your verdicts are published for every user: “Wrong” replaces the meaning, “Right” adds ✓ Expert-reviewed.</Text>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        <Chip on={set === 'sample'} label={`Sample (${SAMPLE_SIZE})`} onPress={() => { setSet('sample'); setPickPage(false); }} />
        <Chip on={set === 'core'} label="Core words" onPress={() => { setSet('core'); setPickPage(false); }} />
        <Chip on={set !== 'sample' && set !== 'core'} label={set !== 'sample' && set !== 'core' ? set : 'A page…'} onPress={() => setPickPage(!pickPage)} />
      </View>
      {pickPage && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
          {pages.map((p) => (
            <Chip key={p} on={set === p} label={p} onPress={() => { setSet(p); setPickPage(false); }} />
          ))}
        </View>
      )}

      {!cards ? (
        <Loading message={msg} />
      ) : (
        <>
          <Card style={{ marginTop: 10 }}>
            <Text style={s.h2}>Accuracy of this set</Text>
            <Text style={s.body}>
              Reviewed <Text style={{ fontWeight: '700' }}>{rev.length}</Text> of {all.length}
              {changed ? ` · ${changed} to review again (changed)` : ''}
            </Text>
            <Text style={s.body}>
              <Text style={{ color: C.good, fontWeight: '700' }}>✓ {n('right')} right ({pct(n('right'))})</Text> ·{' '}
              <Text style={{ color: C.mid, fontWeight: '700' }}>≈ {n('close')} close ({pct(n('close'))})</Text> ·{' '}
              <Text style={{ color: C.bad, fontWeight: '700' }}>✗ {n('wrong')} wrong ({pct(n('wrong'))})</Text>
            </Text>
            <Text style={s.muted}>Right or close: {pct(n('right') + n('close'))}</Text>
          </Card>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
            {FILTERS.map(([f, label]) => (
              <Chip key={f} on={filter === f} label={`${label} (${pick(f).length})`} onPress={() => setFilter(f)} />
            ))}
          </View>

          {!e ? (
            <Text style={[s.muted, { marginTop: 12 }]}>No card here.</Text>
          ) : (
            <>
              <Text style={s.muted}>
                Card {i + 1} / {keys.length} · {e.kind === 'master' ? 'core word' : 'daf term'} · {e.ref}
              </Text>
              <WordCard key={keys[i]} e={e} />
              <ReviewBox key={`r${keys[i]}`} e={e} review={reviews[keys[i]]} token={token} onSaved={setReviews} onDone={nextTodo} />
              <View style={[s.row, { gap: 8, marginTop: 10 }]}>
                <Button title="‹ Previous" kind="secondary" disabled={i === 0} onPress={() => setI(i - 1)} style={{ flex: 1 }} />
                <Button title="Next ›" kind="secondary" disabled={i >= keys.length - 1} onPress={() => setI(i + 1)} style={{ flex: 1 }} />
              </View>
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}

function Chip({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, on && { backgroundColor: C.accent }]}>
      <Text style={{ color: on ? '#fff' : C.accent, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}
