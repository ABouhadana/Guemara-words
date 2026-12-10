import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { C, Loading, s } from '../components/ui';
import {
  LEXICON, LEVEL_NAMES, LexDecisions, LexFilters, LexSession, LexSources, LexWord, SERIES,
  getLexSession, isDecided, lexSources, loadDecisions, saveLexSession, sourceState,
} from '../lib/lexicon';
import { editorToken } from '../lib/corrections';

const STATUS: [string, string][] = [
  ['todo', 'To review'], ['differ', 'Sources differ'], ['agree', 'All agree'], ['later', 'Later'], ['done', 'Reviewed'], ['note', 'Has a note'],
];
const DEFAULT: LexFilters = { levels: [1], series: null, status: ['todo', 'later'], order: 'differ' };

type WordState = 'confirmed' | 'changed' | 'later' | 'todo';

/** Verify home for the Lexique: progress by level or series, a list built from filters, and Continue. */
export default function LexHomeScreen({ onReview }: { onReview: () => void }) {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [decisions, setDecisions] = useState<LexDecisions | null>(null);
  const [sources, setSources] = useState<Record<string, LexSources>>({});
  const [sess, setSess] = useState<LexSession | null>(null);
  const [tab, setTab] = useState<'level' | 'series'>('level');
  const [f, setF] = useState<LexFilters>(DEFAULT);
  const [seriesOpen, setSeriesOpen] = useState(false);

  useEffect(() => {
    editorToken().then(setToken);
    loadDecisions(true).then(setDecisions);
    lexSources().then(setSources);
    getLexSession().then((x) => {
      setSess(x);
      if (x?.filters) setF(x.filters);
    });
  }, []);

  const stateOf = (w: LexWord): WordState => {
    const d = decisions?.[w.n];
    if (d?.status === 'later') return 'later';
    if (isDecided(w, d)) return d!.status as 'confirmed' | 'changed';
    return 'todo';
  };

  const list = useMemo(() => {
    if (!decisions) return [];
    const words = LEXICON.filter((w) => (f.series ? w.series === f.series : f.levels.includes(w.level))).filter((w) => {
      const st = stateOf(w);
      const src = sourceState(sources[w.n]);
      const d = decisions[w.n];
      return f.status.some((k) =>
        k === 'todo' ? st === 'todo'
          : k === 'differ' ? st === 'todo' && src === 'differ'
          : k === 'agree' ? st === 'todo' && src === 'agree'
          : k === 'later' ? st === 'later'
          : k === 'done' ? st === 'confirmed' || st === 'changed'
          : k === 'note' ? !!d?.note : false,
      );
    });
    if (f.order === 'differ') {
      const rank = (w: LexWord) => ({ differ: 0, none: 1, agree: 2 })[sourceState(sources[w.n])];
      return [...words].sort((a, b) => rank(a) - rank(b) || a.n - b.n).map((w) => w.n);
    }
    return words.map((w) => w.n);
  }, [decisions, sources, f]); // eslint-disable-line react-hooks/exhaustive-deps

  if (token === undefined || !decisions) return <Loading message="Loading the Lexique…" />;
  if (!token) {
    return (
      <View style={s.center}>
        <Text style={[s.body, { textAlign: 'center' }]}>Editor mode is off on this device. Enter your GitHub token in Settings → Editor mode.</Text>
      </View>
    );
  }

  const count = (ws: LexWord[]) => {
    const c = { confirmed: 0, changed: 0, later: 0, todo: 0, differ: 0, agree: 0 };
    for (const w of ws) {
      const st = stateOf(w);
      c[st]++;
      if (st === 'todo') {
        const src = sourceState(sources[w.n]);
        if (src === 'differ') c.differ++;
        if (src === 'agree') c.agree++;
      }
    }
    return c;
  };
  const all = count(LEXICON);
  const done = all.confirmed + all.changed;
  const pct = (x: number, t: number) => `${t ? (100 * x) / t : 0}%` as `${number}%`;
  const extrasKept = Object.values(decisions).reduce((t, d) => t + (d.extras?.length ?? 0), 0);
  const notes = Object.values(decisions).filter((d) => d.note).length;
  const compared = Object.values(sources).filter((x) => x.checked.length).length;

  const rows = tab === 'level'
    ? [1, 2, 3, 4].map((l) => ({ key: `l${l}`, name: `Niveau ${l}`, sub: LEVEL_NAMES[l], ws: LEXICON.filter((w) => w.level === l) }))
    : SERIES.map((x) => ({ key: `s${x.series}`, name: `Série ${String(x.series).padStart(2, '0')}`, sub: x.theme, ws: LEXICON.filter((w) => w.series === x.series) }));

  const toggle = (arr: string[] | number[], v: string | number) => ((arr as (string | number)[]).includes(v) ? (arr as (string | number)[]).filter((x) => x !== v) : [...arr, v]);
  const start = async () => {
    const x: LexSession = { ids: list, idx: 0, filters: f, started: new Date().toISOString() };
    await saveLexSession(x);
    onReview();
  };
  const where = sess && sess.idx < sess.ids.length ? sess : null;
  const seriesName = (n: number) => { const x = SERIES.find((y) => y.series === n)!; return `Série ${String(n).padStart(2, '0')} · ${x.theme}`; };
  const filterText = (x: LexFilters) =>
    [x.series ? seriesName(x.series) : x.levels.map((l) => `Niveau ${l}`).join(', '), STATUS.filter(([k]) => x.status.includes(k)).map(([, l]) => l).join(', '), x.order === 'differ' ? 'sources differ first' : 'by N°'].join(' · ');

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24, gap: 12 }}>
        <View>
          <Text style={s.h1}>Verify · Lexique 500</Text>
          <Text style={s.muted}>Check each word's meaning against the sources.</Text>
        </View>

        {where && (
          <Pressable onPress={onReview} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#fff', borderWidth: 2, borderColor: C.accent, borderRadius: 14, padding: 14 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 12, letterSpacing: 0.6, color: C.accent, fontWeight: '700' }}>CONTINUE WHERE YOU LEFT OFF</Text>
              <Text style={{ fontSize: 16, fontWeight: '700', color: C.ink }}>Word {where.idx + 1} of {where.ids.length} · N° {where.ids[where.idx]}</Text>
              <Text style={[s.muted, { fontSize: 13 }]}>{filterText(where.filters)}</Text>
            </View>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: 20, fontWeight: '700' }}>→</Text></View>
          </Pressable>
        )}

        {/* progress */}
        <View style={[s.card, { marginBottom: 0, gap: 10 }]}>
          <Text style={[s.label, { marginTop: 0, marginBottom: 0 }]}>Progress</Text>
          <View style={[s.row, { alignItems: 'baseline', gap: 8 }]}>
            <Text style={{ fontSize: 30, fontWeight: '700', color: C.ink }}>{done}</Text>
            <Text style={[s.muted, { fontSize: 16 }]}>of {LEXICON.length} words reviewed · {Math.round((100 * done) / LEXICON.length)}%</Text>
          </View>
          <Bar total={LEXICON.length} a={all.confirmed} b={all.changed} c={all.later} h={12} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 6 }}>
            <Key color={C.good} label="Confirmed" n={all.confirmed} />
            <Key color={C.accent} label="Meaning changed" n={all.changed} />
            <Key color={C.mid} label="Later" n={all.later} />
            <Key color="#ECE7DC" label="To review" n={all.todo} />
          </View>
          <Text style={[s.muted, { fontSize: 13 }]}>
            {compared
              ? `Of the ${all.todo} to review: ${all.differ} where sources differ · ${all.agree} where all agree`
              : 'Sources not compared yet.'}
            {` · ${extrasKept} extra meaning${extrasKept === 1 ? '' : 's'} kept · ${notes} note${notes === 1 ? '' : 's'}`}
          </Text>
        </View>

        {/* by level / by series */}
        <View style={[s.card, { marginBottom: 0, paddingTop: 12, gap: 8 }]}>
          <Segmented value={tab} options={[['level', 'By level'], ['series', 'By series']]} onChange={(v) => setTab(v as 'level' | 'series')} />
          {rows.map((r) => {
            const c = count(r.ws);
            return (
              <View key={r.key} style={{ gap: 4, paddingVertical: 4 }}>
                <View style={[s.row, { justifyContent: 'space-between', gap: 8 }]}>
                  <Text style={{ fontSize: 14, color: C.ink, flexShrink: 1 }}><Text style={{ fontWeight: '700' }}>{r.name}</Text> <Text style={{ color: C.muted }}>{r.sub}</Text></Text>
                  <Text style={[s.muted, { fontSize: 14 }]}>{c.confirmed + c.changed} / {r.ws.length}</Text>
                </View>
                <Bar total={r.ws.length} a={c.confirmed} b={c.changed} c={c.later} h={8} />
                {compared > 0 && <Text style={{ fontSize: 12, color: C.warnInk }}>{c.differ} with sources differing</Text>}
              </View>
            );
          })}
        </View>

        {/* filters */}
        <View style={[s.card, { marginBottom: 0, gap: 12 }]}>
          <Text style={[s.label, { marginTop: 0, marginBottom: 0 }]}>Build a review list</Text>
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: C.ink }}>Level</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {[1, 2, 3, 4].map((l) => (
                <Chip key={l} on={!f.series && f.levels.includes(l)} label={`Niveau ${l}`} onPress={() => setF({ ...f, series: null, levels: toggle(f.levels, l) as number[] })} />
              ))}
            </View>
          </View>
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: C.ink }}>Series / category</Text>
            <Pressable onPress={() => setSeriesOpen(!seriesOpen)} style={[s.input, { marginVertical: 0, flexDirection: 'row', justifyContent: 'space-between' }]}>
              <Text style={{ fontSize: 16, color: C.ink, flexShrink: 1 }}>{f.series ? seriesName(f.series) : 'All series of the chosen levels'}</Text>
              <Text style={{ color: C.accent }}>{seriesOpen ? '▴' : '▾'}</Text>
            </Pressable>
            {seriesOpen && (
              <View style={{ borderWidth: 1, borderColor: C.border, borderRadius: 10, overflow: 'hidden' }}>
                {[null, ...SERIES.map((x) => x.series)].map((x) => (
                  <Pressable key={String(x)} onPress={() => { setF({ ...f, series: x }); setSeriesOpen(false); }}
                    style={{ paddingVertical: 10, paddingHorizontal: 12, backgroundColor: f.series === x ? C.accentSoft : '#fff', borderTopWidth: x == null ? 0 : 1, borderTopColor: C.border }}>
                    <Text style={{ fontSize: 15, color: C.ink }}>{x == null ? 'All series of the chosen levels' : seriesName(x)}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: C.ink }}>Status</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {STATUS.map(([k, l]) => <Chip key={k} on={f.status.includes(k)} label={l} onPress={() => setF({ ...f, status: toggle(f.status, k) as string[] })} />)}
            </View>
          </View>
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: C.ink }}>Order</Text>
            <Segmented value={f.order} options={[['num', 'By N°'], ['differ', 'Sources differ first']]} onChange={(v) => setF({ ...f, order: v as 'num' | 'differ' })} />
          </View>
        </View>
      </ScrollView>

      <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 18, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.bg }}>
        <Pressable onPress={start} disabled={!list.length}
          style={({ pressed }) => ({ minHeight: 56, borderRadius: 12, backgroundColor: C.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, opacity: !list.length || pressed ? 0.6 : 1 })}>
          <View>
            <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>{where ? 'Start a new review' : 'Start review'}</Text>
            <Text style={{ color: '#fff', fontSize: 12, opacity: 0.9 }}>{list.length} card{list.length === 1 ? '' : 's'} · {f.order === 'differ' ? 'sources differ first' : 'by N°'}</Text>
          </View>
          <Text style={{ color: '#fff', fontSize: 22, fontWeight: '700' }}>→</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Bar({ total, a, b, c, h }: { total: number; a: number; b: number; c: number; h: number }) {
  const w = (x: number) => `${total ? (100 * x) / total : 0}%` as `${number}%`;
  return (
    <View style={{ flexDirection: 'row', height: h, borderRadius: 99, overflow: 'hidden', backgroundColor: '#ECE7DC' }}>
      <View style={{ width: w(a), backgroundColor: C.good }} />
      <View style={{ width: w(b), backgroundColor: C.accent }} />
      <View style={{ width: w(c), backgroundColor: C.mid }} />
    </View>
  );
}

function Key({ color, label, n }: { color: string; label: string; n: number }) {
  return (
    <View style={{ width: '50%', flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 12 }}>
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color, borderWidth: color === '#ECE7DC' ? 1 : 0, borderColor: '#D6CFBF' }} />
      <Text style={{ fontSize: 14, color: C.ink, flex: 1 }}>{label}</Text>
      <Text style={{ fontSize: 14, fontWeight: '700', color: C.ink }}>{n}</Text>
    </View>
  );
}

function Chip({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityState={{ selected: on }} style={[s.chip, { minHeight: 36, justifyContent: 'center' }, on && { backgroundColor: C.accent }]}>
      <Text style={{ color: on ? '#fff' : C.accent, fontWeight: '600', fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

function Segmented({ value, options, onChange }: { value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <View style={{ flexDirection: 'row', backgroundColor: '#F1EDE4', borderRadius: 10, padding: 3 }}>
      {options.map(([k, l]) => (
        <Pressable key={k} onPress={() => onChange(k)} style={{ flex: 1, minHeight: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: value === k ? '#fff' : 'transparent' }}>
          <Text style={{ fontSize: 14, fontWeight: '600', color: C.ink }}>{l}</Text>
        </Pressable>
      ))}
    </View>
  );
}
