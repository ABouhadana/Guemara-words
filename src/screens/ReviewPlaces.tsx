// "See all N places" (reviewers only) and the source badges of the review card (approved by the owner, 28-29 Dec 2026).
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { C, s } from '../components/ui';
import { Literal, RadioRow, Sentence, q } from '../components/QuestionBox';
import { ArtPicture, FrankPicture } from '../components/Pictures';
import type { LexEvidence } from '../lib/lexicon';
import { PlaceState, PlacesFile, RSentence, Shown, SourceWords, byTalmud, loadPlaces, refOf, splitRef } from '../lib/reviewCard';
import { BigBtn, FullContext, Sheet, SheetHead, SrcBadge, label } from './LexPanels';

type Group = { ref: string; p: string; k: number }; // the word can stand several times in one sentence

export function ReviewPlaces({ n, m, others, count, state, shows, onState, onClose, readOnly }: {
  n: string; m: Shown; others: Shown[]; count: number; state: (p: string) => PlaceState; shows: (p: string) => boolean; onState: (p: string, x: PlaceState) => void; onClose: () => void; readOnly?: boolean;
}) {
  const [data, setData] = useState<PlacesFile | null | undefined>(undefined);
  const [ex, setEx] = useState<string | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [ctx, setCtx] = useState(false);
  useEffect(() => { let on = true; loadPlaces(n).then((x) => on && setData(x)).catch(() => on && setData(null)); return () => { on = false; }; }, [n]);
  const list: Group[] = useMemo(() => {
    const g = new Map<string, Group>();
    for (const p of [...(data?.m[m.id] ?? [])].sort(byTalmud)) { const r = refOf(p); const o = g.get(r); if (!o) g.set(r, { ref: r, p, k: 1 }); else { o.k++; if (shows(p) && !shows(o.p)) o.p = p; } }
    return [...g.values()];
  }, [data, m.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const tractates = useMemo(() => { const t = new Map<string, number[]>(); list.forEach((x, i) => { const k = splitRef(x.ref).tractate; t.set(k, [...(t.get(k) ?? []), i]); }); return [...t]; }, [list]);
  const open = ex ?? tractates[0]?.[0] ?? '';
  const seen = (x: Group) => shows(x.p);
  const gone = (x: Group) => { const z = state(x.p); return z === 'rem' || z.startsWith('move:'); };
  const title = `${count} place${count === 1 ? '' : 's'}`;
  const pill = (t: string, off?: boolean) => <Text style={[{ backgroundColor: C.accentSoft, color: C.accent, borderRadius: 10, overflow: 'hidden', paddingHorizontal: 12, paddingVertical: 8, fontSize: 15, fontWeight: '700' }, off && { opacity: 0.5, textDecorationLine: 'line-through' }]}>{t}</Text>;

  if (at != null && list[at]) {
    const x = list[at], z = state(x.p), r = splitRef(x.ref), t = data!.t[x.p];
    const go = (d: number) => { const i = (at + d + list.length) % list.length; setAt(i); setCtx(false); setEx(splitRef(list[i].ref).tractate); };
    const to = others.find((o) => z === `move:${o.id}`);
    return (
      <Sheet onClose={onClose} tall>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Pressable onPress={() => { setAt(null); setCtx(false); }} accessibilityRole="button" style={[q.act, { minHeight: 44 }]}><Text style={{ fontSize: 14, fontWeight: '600', color: C.accent }}>‹ Back to {r.tractate}</Text></Pressable>
          <Text style={[s.muted, { fontSize: 13 }]}>{at + 1} of {list.length}</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 22, color: C.muted }}>✕</Text></Pressable>
        </View>
        <Text style={{ fontSize: 22, fontWeight: '700', color: C.ink }}>{r.tractate} {r.daf}</Text>
        {pill(to ? to.en : m.en, z === 'rem')}
        <ScrollView key={x.p} style={{ flex: 1 }} contentContainerStyle={{ gap: 10 }}>
          <View style={[s.card, { marginBottom: 0, gap: 8 }]}>
            <Sentence p={x.p} x={t} size={20} head={x.k > 1 ? `${x.ref} · the word stands ${x.k} times in this sentence` : undefined} />
            {ctx && t && <FullContext place={{ ref: x.ref, he: t.he.join(''), hlStart: t.he[0].length, hlEnd: t.he[0].length + t.he[1].length }} />}
            <Pressable onPress={() => setCtx(!ctx)} accessibilityRole="button" style={[s.ctxBtn, { minHeight: 44, justifyContent: 'center' }]}><Text style={s.ctxBtnText}>{ctx ? 'Hide full context ▴' : 'Show full context ▾'}</Text></Pressable>
            {!readOnly && (
              <View accessibilityRole="radiogroup" style={{ gap: 6 }}>
                <RadioRow on={z === 'show' && seen(x)} text="Show to students" onPress={() => onState(x.p, 'show')} />
                <RadioRow on={z === 'hide' || (z === 'show' && !seen(x))} text="Hide from students" onPress={() => onState(x.p, 'hide')} />
                <RadioRow on={z === 'rem'} text="Remove from card" onPress={() => onState(x.p, 'rem')} />
                {others.map((o) => <RadioRow key={o.id} on={z === `move:${o.id}`} text={`Move to “${o.en}”`} onPress={() => onState(x.p, `move:${o.id}`)} />)}
              </View>
            )}
          </View>
        </ScrollView>
        <View style={[s.row, { gap: 8 }]}><BigBtn title="‹ Previous" onPress={() => go(-1)} /><BigBtn title="Next ›" onPress={() => go(1)} kind="strong" /></View>
      </Sheet>
    );
  }
  return (
    <Sheet onClose={onClose} tall>
      <SheetHead title={title} sub={data ? `${tractates.length} tractate${tractates.length === 1 ? '' : 's'} · 🔒 Only reviewers see` : ''} onClose={onClose} />
      {pill(m.en)}
      <Text style={{ fontSize: 13, fontWeight: '600', color: C.goodInk }}>Green: students see a sentence there</Text>
      {data === undefined && <ActivityIndicator color={C.accent} style={{ marginTop: 20 }} />}
      {data === null && <Text style={s.muted}>The places could not be loaded. Check the connection and try again.</Text>}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 6 }}>
        {tractates.map(([t, idx]) => {
          const on = open === t, green = idx.some((i) => seen(list[i]));
          return (
            <View key={t} style={{ backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 12 }}>
              <Pressable onPress={() => setEx(on ? '' : t)} accessibilityRole="button" accessibilityState={{ expanded: on }} style={[s.row, { minHeight: 48, paddingHorizontal: 12, gap: 8 }]}>
                <Text style={{ flex: 1, fontSize: 16, fontWeight: '600', color: green ? C.goodInk : C.ink }}>{t}</Text>
                <Text style={{ minWidth: 28, textAlign: 'center', backgroundColor: C.sand, color: '#5E4513', borderRadius: 999, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 2, fontSize: 13, fontWeight: '700' }}>{idx.filter((i) => !gone(list[i])).reduce((a, i) => a + list[i].k, 0)}</Text>
                <Text style={{ width: 16, color: C.muted }}>{on ? '▴' : '▾'}</Text>
              </Pressable>
              {on && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 12, paddingBottom: 12 }}>
                  {idx.map((i) => {
                    const x = list[i], r = splitRef(x.ref), twice = idx.filter((j) => splitRef(list[j].ref).daf === r.daf).length > 1, g = gone(x), sub = g ? (state(x.p) === 'rem' ? 'removed' : 'moved') : seen(x) ? '✓ students' : x.k > 1 ? `word × ${x.k}` : '';
                    const ink = g ? C.muted : seen(x) ? C.goodInk : C.accent;
                    return (
                      <Pressable key={x.p} onPress={() => setAt(i)} accessibilityRole="button" accessibilityLabel={`${x.ref}${seen(x) ? ', students see it' : ''}`} style={({ pressed }) => ({ width: '23%', minHeight: 44, borderWidth: 1.5, borderColor: g ? '#D6CFBF' : C.accent, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', opacity: pressed ? 0.7 : 1 })}>
                        <Text style={{ fontSize: 15, fontWeight: '700', color: ink, textDecorationLine: g ? 'line-through' : 'none' }}>{r.daf}{twice ? `:${r.seg}` : ''}</Text>
                        {!!sub && <Text style={{ fontSize: 10, lineHeight: 12, fontWeight: '600', color: ink }}>{sub}</Text>}
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>
    </Sheet>
  );
}

// ---------- the sources ----------
const TEXT: Record<string, string> = { agree: '✓ Agrees. This source gives this meaning here.', partial: '≈ Partly agrees. Its word is close, but less exact.', differ: '✗ Different. This source gives another meaning in this sentence.', none: '○ Not compared at this sentence.' };
const PRIVATE = ['Soncino', 'CAL'];
export function SourceSheet({ src, m, p, x, ev, onClose }: { src: SourceWords | ['dict', string, string]; m: Shown; p: string; x?: RSentence; ev?: LexEvidence; onClose: () => void }) {
  const { width } = useWindowDimensions();
  const boxW = Math.min(width, 520) - 62;
  const dict = src[0] === 'dict', name = dict ? src[1] : src[0], tone = dict ? 'agree' : (src[1] as 'agree');
  const art = name === 'ArtScroll' && ev?.art && ev.art.ref === refOf(p) ? ev.art : undefined; // the picture, only when it is of this very sentence
  return (
    <Sheet onClose={onClose}>
      <SheetHead title={dict ? 'Dictionary' : refOf(p)} left={<SrcBadge name={name} tone={tone} />} onClose={onClose} />
      <Text style={{ backgroundColor: tone === 'agree' ? C.goodSoft : tone === 'partial' ? C.partSoft : tone === 'differ' ? C.warnSoft : '#F1EDE4', color: C.ink, borderRadius: 10, overflow: 'hidden', paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, lineHeight: 20 }}>{dict ? `✓ Agrees. This dictionary gives the meaning “${m.en}”.` : TEXT[tone]}</Text>
      {PRIVATE.includes(name) && <Text style={{ fontSize: 13, color: C.muted }}>🔒 Reviewers only. Students never see this source.</Text>}
      <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: 8, paddingBottom: 4 }}>
        {!dict && <Sentence p={p} x={x} />}
        {name === 'Frank' && ev?.frank?.map((f, i) => f.crop ? <FrankPicture key={i} crop={f.crop} page={f.page} head={f.head} boxW={boxW} sense={f.sense} /> : f.senses.map((z) => <Text key={z.n} style={s.body}>{z.n}. {z.en}</Text>))}
        {!!art?.crop && <ArtPicture crop={art.crop} where={art.ref.split(':')[0]} boxW={boxW} />}
        {name === 'Jastrow' && ev?.jas ? (
          <View style={[s.card, { marginBottom: 0, gap: 6 }]}><Text style={label}>Jastrow · {ev.jas.headword}</Text>{ev.jas.senses.map((z) => <Text key={z.n} style={[s.body, { fontSize: 15, lineHeight: 21 }]}>{z.n}. {z.text}</Text>)}</View>
        ) : name !== 'Frank' && (
          <View style={[s.card, { marginBottom: 0, gap: 6 }]}>
            <Text style={label}>{name}{name === 'Goldschmidt' ? ' · German, his word in English' : ''}</Text>
            <Text style={[s.body, { fontWeight: '700' }]}>{dict ? src[2] : `“${src[2]}”`}</Text>
            {!dict && !!src[3] && <Text style={[s.body, { fontSize: 15, lineHeight: 22 }]}><Literal t={src[3]} b={(src as SourceWords)[4]} /></Text>}
          </View>
        )}
      </ScrollView>
      <BigBtn title="Back" onPress={onClose} />
    </Sheet>
  );
}

export function LegendReview({ onClose }: { onClose: () => void }) {
  const row = (b: React.ReactNode, t: string, x: string) => <View key={t} style={[s.row, { alignItems: 'flex-start', gap: 10 }]}><View style={{ width: 104 }}>{b}</View><Text style={[s.body, { flex: 1, fontSize: 15, lineHeight: 21 }]}><Text style={{ fontWeight: '700' }}>{t}</Text> {x}</Text></View>;
  return (
    <Sheet onClose={onClose}>
      <SheetHead title="What the badges mean" onClose={onClose} />
      <ScrollView>
        <View style={[s.card, { marginBottom: 0, gap: 14 }]}>
          {row(<SrcBadge name="Steinsaltz" tone="agree" />, 'Agrees.', 'The source gives this meaning.')}
          {row(<SrcBadge name="Partial" tone="partial" />, 'Partly agrees.', 'Its word is close, but less exact.')}
          {row(<SrcBadge name="ArtScroll" tone="differ" />, 'Different.', 'The source gives another meaning in this sentence.')}
          {row(<SrcBadge name="Frank" tone="none" />, 'Not compared', 'at this sentence.')}
          {row(<SrcBadge name="Goldschmidt" tone="agree" />, 'Goldschmidt:', 'a German translation of the whole Talmud.')}
          {row(<SrcBadge name="Soncino" tone="agree" />, 'Soncino:', 'an English translation. 🔒 Reviewers only.')}
          {row(<SrcBadge name="CAL" tone="agree" />, 'CAL:', 'an online dictionary of Aramaic. 🔒 Reviewers only.')}
        </View>
      </ScrollView>
      <BigBtn title="Got it" onPress={onClose} />
    </Sheet>
  );
}
