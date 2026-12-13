// Verification of the Lexique: source badges, their legend, what each source says (badge panels) and the places
// where a meaning occurs ("All places"). Approved mockups, 2026-12-11.
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { C, EnglishHtml, HebrewSentence, MarkedText, s } from '../components/ui';
import { BadgeTone, LexEvidence, LexPlace, LexPlaces, PlacesSummary, SourceName, lexPlaces, preparedUrl } from '../lib/lexicon';
import { getPage, getSegment } from '../lib/sefaria';
import { shortPhrase } from '../lib/shared';
import { TRACTATES } from '../data/tractates';

export const label = { fontSize: 12, textTransform: 'uppercase' as const, letterSpacing: 0.6, color: C.muted };

const TONE: Record<BadgeTone, { bg: string; ink: string; sym: string; border?: string; dashed?: boolean }> = {
  none: { bg: '#fff', ink: '#8A8F99', sym: '○ ', border: '#B9B2A3', dashed: true },
  agree: { bg: C.goodSoft, ink: C.goodInk, sym: '✓ ' },
  partial: { bg: C.partSoft, ink: C.partInk, sym: '≈ ' },
  differ: { bg: C.warnSoft, ink: C.warnInk, sym: '✗ ' },
  alt: { bg: '#fff', ink: C.altInk, sym: '', border: C.altLine },
};

/** A source badge: ✓ green agrees, ≈ yellow partial, ✗ orange different, white = gives an alternate meaning. */
export function SrcBadge({ name, tone, onPress }: { name: string; tone: BadgeTone; onPress?: () => void }) {
  const t = TONE[tone];
  const text = (
    t.dashed ? (
      <View style={{ borderRadius: 6, borderWidth: 1, borderStyle: 'dashed', borderColor: t.border, backgroundColor: t.bg, paddingHorizontal: 6, paddingVertical: 1 }}>
        <Text style={{ color: t.ink, fontSize: 12, fontWeight: '700' }}>{t.sym}{name}</Text>
      </View>
    ) : (
    <Text style={{ backgroundColor: t.bg, color: t.ink, borderRadius: 6, overflow: 'hidden', paddingHorizontal: 7, paddingVertical: t.border ? 1 : 2, fontSize: 12, fontWeight: '700', borderWidth: t.border ? 1 : 0, borderColor: t.border }}>
      {t.sym}{name.replace(/ ✓✓$/, '')}
    </Text>
    )
  );
  if (!onPress) return text;
  return (
    <Pressable onPress={onPress} hitSlop={4} accessibilityRole="button" accessibilityLabel={`${name}: see what this source says`} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, minHeight: 26, justifyContent: 'center' })}>
      {text}
    </Pressable>
  );
}

export function Sheet({ onClose, children, tall }: { onClose: () => void; children: React.ReactNode; tall?: boolean }) {
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(31,36,48,0.45)', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: C.bg, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 24, gap: 10, maxHeight: '90%', ...(tall ? { height: '86%' } : {}) }}>
          <View style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#D6CFBF' }} />
          {children}
        </View>
      </View>
    </Modal>
  );
}

function SheetHead({ title, sub, left, onClose }: { title: string; sub?: string; left?: React.ReactNode; onClose: () => void }) {
  return (
    <View style={[s.row, { justifyContent: 'space-between', gap: 8 }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={[s.row, { gap: 8, flexWrap: 'wrap' }]}>{left}<Text style={{ fontSize: 19, fontWeight: '700', color: C.ink }}>{title}</Text></View>
        {!!sub && <Text style={[s.muted, { fontSize: 13 }]}>{sub}</Text>}
      </View>
      <Pressable onPress={onClose} accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 22, color: C.muted }}>✕</Text></Pressable>
    </View>
  );
}

function BigBtn({ title, onPress, kind = 'soft', flex = 1 }: { title: string; onPress: () => void; kind?: 'soft' | 'strong'; flex?: number }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ flex, minHeight: 50, borderRadius: 12, backgroundColor: kind === 'strong' ? C.accent : C.accentSoft, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
      <Text style={{ color: kind === 'strong' ? '#fff' : C.accent, fontSize: 16, fontWeight: '600' }}>{title}</Text>
    </Pressable>
  );
}

// ---------- legend ----------
export function LegendSheet({ onClose }: { onClose: () => void }) {
  const row = (badge: React.ReactNode, title: string, text: string) => (
    <View style={[s.row, { alignItems: 'flex-start', gap: 10 }]}>
      <View style={{ width: 100 }}>{badge}</View>
      <Text style={[s.body, { flex: 1, fontSize: 15, lineHeight: 21 }]}><Text style={{ fontWeight: '700' }}>{title}</Text> {text}</Text>
    </View>
  );
  return (
    <Sheet onClose={onClose}>
      <SheetHead title="What the badges mean" onClose={onClose} />
      <ScrollView contentContainerStyle={{ gap: 10 }}>
        <View style={[s.card, { marginBottom: 0, gap: 14 }]}>
          {row(<SrcBadge name="Sefaria" tone="agree" />, 'Agrees.', 'The source gives this meaning in its literal translation (Sefaria’s bold, Steinsaltz’s bracket, ArtScroll’s bold), or the dictionary sense fits.')}
          {row(<SrcBadge name="Partial" tone="partial" />, 'Partly agrees.', 'The meaning is only in the source’s explanation, not in its literal words (“· context”). Counted as partial until a hand-checked sample shows it is reliable.')}
          {row(<SrcBadge name="ArtScroll" tone="differ" />, 'Different.', 'The source gives another meaning at this passage.')}
          <View style={{ borderTopWidth: 1, borderTopColor: '#EEEAE0', paddingTop: 12 }}>
            {row(<SrcBadge name="Jastrow" tone="alt" />, 'Alternate meanings', '(sand section): plain white badge, no symbol. It only names the source that gives that other meaning.')}
          </View>
          {row(<SrcBadge name="Jastrow" tone="none" />, 'Not checked yet.', 'This source has not been compared for this word yet (daf terms until their comparison run; ArtScroll where the amud is not recorded).')}
          {row(<SrcBadge name="Aligner" tone="agree" />, 'Aligner:', 'the statistical aligner confirms our reading of Sefaria by counting over the whole Bavli (it was “Sefaria ✓✓” before).')}
        </View>
        <Text style={[s.muted, { fontSize: 14, lineHeight: 20 }]}>Tap any badge to see what that source says at this passage.</Text>
      </ScrollView>
      <BigBtn title="Got it" onPress={onClose} />
    </Sheet>
  );
}

// ---------- what a source says (badge panel) ----------
export type BadgeOpen = { badge: string; source: SourceName | 'Aligner'; tone: BadgeTone; meaning: string; sameText?: string };

const LITERAL: Record<string, string> = {
  Sefaria: 'Sefaria’s bold (literal) words give this meaning.',
  'Steinsaltz HE': 'Steinsaltz’s bracket (literal Hebrew) gives this meaning.',
  ArtScroll: 'ArtScroll’s literal translation gives this meaning.',
  Jastrow: 'This sense of the Jastrow entry gives this meaning.',
  Frank: 'This entry of Frank gives this meaning.',
  Aligner: 'Counting over the whole Bavli, the aligner links the word to the same English words as our reading.',
};

export function BadgePanel({ open, ev, word, onClose }: { open: BadgeOpen; ev?: LexEvidence; word: string; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const [fullPage, setFullPage] = useState<number | null>(null);
  const [artBig, setArtBig] = useState(false); // ArtScroll picture opened full screen
  const [artTurn, setArtTurn] = useState(false); // …and turned sideways to fill the screen
  const src = open.source;
  const quote = src === 'Aligner' ? undefined : open.sameText ? ev?.same[open.sameText]?.[src] : ev?.agree[src];
  const t = TONE[open.tone];
  const status =
    open.tone === 'differ'
      ? `✗ Different · ${src} gives “${open.meaning}” at this passage.`
      : open.tone === 'partial'
        ? `≈ Partial · the meaning is only in ${src}’s explanation, not in its literal translation.`
        : `✓ Agrees · ${LITERAL[src] ?? ''}${src === 'Jastrow' && ev?.jas?.citesHere ? ' It cites this very page.' : ''}`;
  const m = ev?.main;
  const ph = m ? shortPhrase(m.he, m.hlStart, m.hlEnd, 6, 22) : null;
  const marks = quote ? [quote] : [];
  const boxW = Math.min(width, 520) - 32 - 30;

  const sentence = m && ph && (
    <>
      <Text style={label}>Sentence · {m.ref}</Text>
      <View style={[s.phraseBox, { marginTop: 4 }]}>
        <HebrewSentence text={m.he.slice(ph.start, ph.end)} start={m.hlStart - ph.start} end={m.hlEnd - ph.start} size={20} />
        {src === 'Sefaria' && <EnglishHtml html={m.enHtml} marks={marks} style={{ marginTop: 6 }} />}
      </View>
    </>
  );

  let body: React.ReactNode = null;
  if (src === 'Sefaria') {
    body = (
      <>
        {sentence}
        <Text style={[s.muted, { fontSize: 13, lineHeight: 18 }]}><Text style={{ fontWeight: '700' }}>Bold</Text> = Sefaria’s literal translation · plain = its explanation. Highlighted = the words the meaning was taken from.</Text>
      </>
    );
  } else if (src === 'Steinsaltz HE') {
    const p = ev?.stz?.pair;
    body = (
      <>
        {sentence}
        <Text style={[label, { marginTop: 8 }]}>Steinsaltz · Hebrew</Text>
        {!!p && (
          <Text style={[s.he, { fontSize: 19, lineHeight: 30 }]}>
            <Text style={{ fontWeight: '700' }}>{p.aramaic}</Text>
            {p.hebrew ? <Text style={open.tone === 'agree' ? s.hl : undefined}> [{p.hebrew}]</Text> : null}
          </Text>
        )}
        {!!ev?.stz?.explanation && <MarkedText rtl text={ev.stz.explanation} marks={marks} style={{ fontSize: 17, lineHeight: 28 }} />}
        <Text style={[s.muted, { fontSize: 13, lineHeight: 18 }]}>Bold = the Aramaic · [bracket] = Steinsaltz’s literal Hebrew · then his explanation. Highlighted = the words the meaning was taken from.</Text>
      </>
    );
  } else if (src === 'Jastrow' && ev?.jas) {
    const j = ev.jas;
    const sense = j.senses.find((x) => x.n === j.sense);
    body = (
      <>
        {sentence}
        <Text style={[label, { marginTop: 8 }]}>Jastrow · entry</Text>
        <Text style={[s.he, { fontSize: 24, fontWeight: '700' }]}>{j.headword}</Text>
        {j.senses.map((x) => (
          <View key={x.n} style={{ backgroundColor: x.n === j.sense ? C.hl : 'transparent', borderRadius: 6, padding: x.n === j.sense ? 6 : 0 }}>
            <Text style={[s.body, { fontSize: 15, lineHeight: 22 }]}>{x.n}. {x.text}</Text>
          </View>
        ))}
        {!!sense && (
          <Text style={[s.muted, { fontSize: 13, lineHeight: 19 }]}>
            {sense.cites.length ? `Passages cited for this sense: ${sense.cites.join(' · ')}` : 'No passage cited for this sense.'}
            {'\n'}
            <Text style={{ fontWeight: '700', color: j.citesHere ? C.goodInk : C.partInk }}>{j.citesHere ? `This passage (${m?.ref.split(':')[0]}) is cited.` : `This passage (${m?.ref.split(':')[0]}) is not cited.`}</Text>
          </Text>
        )}
      </>
    );
  } else if (src === 'Frank' && ev?.frank?.length) {
    body = (
      <>
        {ev.frank.map((f, i) => (
          <View key={i} style={{ gap: 6 }}>
            <Text style={label}>Frank · picture of your scan</Text>
            {f.crop ? (
              <Image source={{ uri: preparedUrl(f.crop.file) }} accessibilityLabel={`Frank page ${f.page}, entry ${f.head}`} style={{ width: boxW, height: (boxW * f.crop.h) / f.crop.w, borderWidth: 2, borderColor: '#C77700', borderRadius: 4, backgroundColor: '#EFE8D4' }} resizeMode="contain" />
            ) : (
              f.senses.map((x) => <Text key={x.n} style={s.body}>{x.n}. {x.en}</Text>)
            )}
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={[s.muted, { fontSize: 13 }]}>Page {f.page}{f.sense ? ` · sense ${f.sense}` : ''}</Text>
              {!!f.crop && <Pressable onPress={() => setFullPage(i)} hitSlop={8}><Text style={[s.link, { fontSize: 14 }]}>Full page ›</Text></Pressable>}
            </View>
          </View>
        ))}
        {sentence}
      </>
    );
  } else if (src === 'ArtScroll' && ev?.art) {
    body = (
      <>
        {sentence}
        <Text style={[label, { marginTop: 8 }]}>ArtScroll · {ev.art.ref.split(':')[0]}</Text>
        {!!ev.art.crop && (
          <>
            <Pressable onPress={() => { setArtTurn(false); setArtBig(true); }} accessibilityRole="imagebutton" accessibilityLabel={`ArtScroll, ${ev.art.ref.split(':')[0]}, the passage with the quoted words highlighted. Tap to enlarge`}>
              <Image source={{ uri: preparedUrl(ev.art.crop.file) }} style={{ width: boxW, height: (boxW * ev.art.crop.h) / ev.art.crop.w, borderWidth: 2, borderColor: '#C77700', borderRadius: 4, backgroundColor: '#fff' }} resizeMode="contain" />
            </Pressable>
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={[s.muted, { fontSize: 13, flex: 1 }]}>Picture of your recording · quoted words in yellow</Text>
              <Pressable onPress={() => { setArtTurn(false); setArtBig(true); }} hitSlop={8}><Text style={[s.link, { fontSize: 14 }]}>Enlarge ›</Text></Pressable>
            </View>
          </>
        )}
        <MarkedText text={ev.art.quote} marks={marks.length ? marks : [ev.art.quote]} style={{ fontSize: 16, lineHeight: 24 }} />
        <Text style={[s.muted, { fontSize: 13, lineHeight: 18 }]}>Read from your recording of this amud. ArtScroll’s rendering of the word: “{ev.art.meaning}”.</Text>
      </>
    );
  } else if (src === 'Aligner' && ev?.aligner) {
    const a = ev.aligner;
    const total = (ev.dist ?? []).reduce((x, d) => x + d.n, 0);
    body = (
      <>
        <Text style={label}>Aligner · this sentence</Text>
        <View style={[s.card, { marginBottom: 0, gap: 8 }]}>
          <View style={[s.row, { justifyContent: 'center' }]}><Text style={{ fontSize: 20, fontWeight: '700', color: C.ink, backgroundColor: C.accentSoft, borderWidth: 2, borderColor: C.accent, borderRadius: 6, paddingHorizontal: 8, overflow: 'hidden' }}>{word}</Text></View>
          <Text style={{ textAlign: 'center', color: C.accent, fontSize: 18 }}>↓</Text>
          <View style={[s.row, { justifyContent: 'center', flexWrap: 'wrap', gap: 6 }]}>
            {a.words.length ? a.words.map((x) => <Text key={x} style={{ fontSize: 16, fontWeight: '700', color: C.ink, backgroundColor: C.accentSoft, borderWidth: 2, borderColor: C.accent, borderRadius: 6, paddingHorizontal: 8, overflow: 'hidden' }}>{x}</Text>) : <Text style={s.muted}>no English word clearly linked here</Text>}
          </View>
          {!!m && <EnglishHtml html={m.enHtml} marks={a.words} style={{ marginTop: 6, fontSize: 14 }} />}
          <Text style={[s.muted, { fontSize: 13, lineHeight: 18 }]}>Learnt by counting over {a.n.toLocaleString()} sentences of this word: a clear English match in at least {Math.round(a.lower * 100)}% of them (60% needed to count).</Text>
        </View>
        {!!ev.dist?.length && (
          <>
            <Text style={[label, { marginTop: 8 }]}>Meanings among the {total} places checked</Text>
            {ev.dist.slice(0, 6).map((d, i) => {
              const mine = ev.places?.main && d.meaning === ev.places.main.meaning;
              const pct = Math.round((d.n / total) * 100);
              return (
                <View key={i} style={{ gap: 3 }}>
                  <View style={[s.row, { justifyContent: 'space-between', gap: 8 }]}>
                    <Text style={{ flex: 1, fontSize: 14, color: mine ? C.ink : C.inkSoft, fontWeight: mine ? '700' : '400' }}>{d.other ? `${d.meaning} (another word)` : d.meaning}</Text>
                    <Text style={{ fontSize: 14, color: mine ? C.ink : C.inkSoft, fontWeight: mine ? '700' : '400' }}>{pct}%</Text>
                  </View>
                  <View style={{ height: 8, backgroundColor: '#EEEAE0', borderRadius: 4 }}><View style={{ width: `${pct}%`, height: 8, backgroundColor: mine ? C.good : '#8C93A3', borderRadius: 4 }} /></View>
                </View>
              );
            })}
          </>
        )}
      </>
    );
  } else body = sentence;

  const fp = fullPage != null ? ev?.frank?.[fullPage]?.crop : null;
  return (
    <Sheet onClose={onClose}>
      <SheetHead title={m?.ref.split(':')[0] ?? ''} left={<SrcBadge name={open.badge} tone={open.tone} />} onClose={onClose} />
      <Text style={{ flexShrink: 0, backgroundColor: t.bg, color: t.ink, borderRadius: 10, overflow: 'hidden', paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, lineHeight: 20, borderWidth: t.border ? 1 : 0, borderColor: t.border }}>{status}</Text>
      {!!quote && <Text style={[s.muted, { fontSize: 13, flexShrink: 0 }]}>{src}’s words: “{quote.replace(/<[^>]+>/g, '')}”</Text>}
      <ScrollView style={{ flexGrow: 0, flexShrink: 1, minHeight: 0 }} contentContainerStyle={{ gap: 8, paddingBottom: 4 }}>{body}</ScrollView>
      <BigBtn title="Back" onPress={onClose} />
      {!!fp && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setFullPage(null)}>
          <View style={{ flex: 1, backgroundColor: 'rgba(31,36,48,0.85)', paddingTop: 40 }}>
            <View style={[s.row, { justifyContent: 'space-between', paddingHorizontal: 16 }]}>
              <Text style={{ color: '#fff', fontSize: 17, fontWeight: '700' }}>Frank · page {ev?.frank?.[fullPage!].page}</Text>
              <Pressable onPress={() => setFullPage(null)} accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 22, color: '#fff' }}>✕</Text></Pressable>
            </View>
            <ScrollView contentContainerStyle={{ padding: 12, alignItems: 'center' }}>
              {(() => {
                const W = Math.min(width, 700) - 24;
                const H = (W * fp.ph) / fp.pw;
                const [x0, y0, x1, y1] = fp.box;
                return (
                  <View style={{ width: W, height: H }}>
                    <Image source={{ uri: preparedUrl(fp.page) }} style={{ width: W, height: H, backgroundColor: '#fff' }} resizeMode="contain" accessibilityLabel="Frank, whole page" />
                    <View pointerEvents="none" style={{ position: 'absolute', left: x0 * W, top: y0 * H, width: (x1 - x0) * W, height: (y1 - y0) * H, borderWidth: 3, borderColor: '#C77700', backgroundColor: 'rgba(252,231,168,0.25)' }} />
                  </View>
                );
              })()}
            </ScrollView>
          </View>
        </Modal>
      )}
      {artBig && !!ev?.art?.crop && (() => {
        const c = ev!.art!.crop!;
        const SW = width, SH = height - 60; // room for the top bar
        // straight: fill the width, scroll if taller. Turned: the picture's width runs along the screen's height.
        let w = SW - 16, h = (w * c.h) / c.w;
        if (artTurn) { w = SH - 16; h = (w * c.h) / c.w; if (h > SW - 16) { h = SW - 16; w = (h * c.w) / c.h; } }
        return (
          <Modal visible transparent animationType="fade" supportedOrientations={['portrait', 'landscape']} onRequestClose={() => setArtBig(false)}>
            <View style={{ flex: 1, backgroundColor: 'rgba(31,36,48,0.92)', paddingTop: 36 }}>
              <View style={[s.row, { justifyContent: 'space-between', paddingHorizontal: 12, gap: 8 }]}>
                <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700", flex: 1 }}>ArtScroll · {ev!.art!.ref.split(':')[0]}</Text>
                <Pressable onPress={() => setArtTurn((x) => !x)} accessibilityLabel={artTurn ? 'Show straight' : 'Turn sideways to fill the screen'} style={{ height: 44, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: '#fff', fontSize: 15, fontWeight: '600' }}>{artTurn ? '↺ Straight' : '↻ Rotate'}</Text>
                </Pressable>
                <Pressable onPress={() => setArtBig(false)} accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 22, color: '#fff' }}>✕</Text></Pressable>
              </View>
              {artTurn ? (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                  <View style={{ width: h, height: w }}>
                    <Image source={{ uri: preparedUrl(c.file) }} resizeMode="contain" accessibilityLabel="ArtScroll passage, turned sideways"
                      style={{ position: 'absolute', width: w, height: h, left: (h - w) / 2, top: (w - h) / 2, backgroundColor: '#fff', transform: [{ rotate: '90deg' }] }} />
                  </View>
                </View>
              ) : (
                <ScrollView maximumZoomScale={4} minimumZoomScale={1} contentContainerStyle={{ padding: 8, alignItems: 'center', justifyContent: 'center', flexGrow: 1 }}>
                  <Image source={{ uri: preparedUrl(c.file) }} resizeMode="contain" accessibilityLabel="ArtScroll passage, enlarged" style={{ width: w, height: h, backgroundColor: '#fff' }} />
                </ScrollView>
              )}
            </View>
          </Modal>
        );
      })()}
    </Sheet>
  );
}

// ---------- all places with a meaning ----------
const ORDER = new Map(TRACTATES.map((t, i) => [t.sefaria, i]));
const splitRef = (ref: string) => {
  const m = ref.match(/^(.*) (\d+[ab])(?::(\d+))?$/);
  return m ? { tractate: m[1], daf: m[2], seg: m[3] ? Number(m[3]) : null } : { tractate: ref, daf: '', seg: null };
};

/** In the full lists a place holds only its reference: its sentence is loaded from Sefaria when it is opened. */
const segText = new Map<string, { he: string; enHtml: string } | null>();
function useForce() {
  const [, set] = useState(0);
  return () => set((x) => x + 1);
}
let forcePlaces: (() => void) | null = null;
function withText(p: LexPlace): LexPlace {
  if (p.he != null) return p;
  const got = segText.get(p.ref);
  if (got) return { ...p, ...got };
  if (got === undefined) {
    segText.set(p.ref, null);
    getSegment(p.ref).then((x) => { segText.set(p.ref, { he: x.he, enHtml: x.enHtml }); forcePlaces?.(); }).catch(() => segText.delete(p.ref));
  }
  return p;
}

export function PlacesSheet({ n, summary, kind, hereRef, onClose }: { n: number; summary: PlacesSummary; kind: 'main' | 'alt'; hereRef?: string; onClose: () => void }) {
  const [data, setData] = useState<LexPlaces | null | undefined>(undefined);
  const here = hereRef ? splitRef(hereRef).tractate : '';
  const [ex, setEx] = useState<string | null>(null);
  const [at, setAt] = useState<number | null>(null); // index in the flat list
  const [ctx, setCtx] = useState(false);
  const force = useForce();
  useEffect(() => {
    forcePlaces = force;
    return () => { forcePlaces = null; };
  });

  useEffect(() => {
    lexPlaces(n).then(setData);
  }, [n]);

  const places: LexPlace[] = useMemo(() => {
    const g = data?.groups[summary.group];
    if (!g) return [];
    return [...g.places].sort((a, b) => {
      const A = splitRef(a.ref);
      const B = splitRef(b.ref);
      const oa = A.tractate === here ? -1 : ORDER.get(A.tractate) ?? 999;
      const ob = B.tractate === here ? -1 : ORDER.get(B.tractate) ?? 999;
      const da = parseInt(A.daf, 10) * 2 + (A.daf.endsWith('b') ? 1 : 0);
      const db = parseInt(B.daf, 10) * 2 + (B.daf.endsWith('b') ? 1 : 0);
      return oa - ob || A.tractate.localeCompare(B.tractate) || da - db || (A.seg ?? 0) - (B.seg ?? 0);
    });
  }, [data, summary.group, here]);
  const tractates = useMemo(() => {
    const out: { name: string; idx: number[] }[] = [];
    places.forEach((p, i) => {
      const t = splitRef(p.ref).tractate;
      const last = out[out.length - 1];
      if (last?.name === t) last.idx.push(i);
      else out.push({ name: t, idx: [i] });
    });
    return out;
  }, [places]);
  useEffect(() => {
    if (tractates.length && ex === null) setEx(tractates[0].name);
  }, [tractates, ex]);

  const tone = kind === 'main' ? { bg: C.accentSoft, ink: C.accent } : { bg: C.sand, ink: C.sandInk };
  const title = `${kind === 'main' ? 'Same meaning' : 'Alternate meaning'} · ${places.length} places`;
  const sub = data ? `${tractates.length} tractate${tractates.length > 1 ? 's' : ''} · ${data.every ? 'every place in the Bavli, sorted by meaning' : `among the ${data.sampled} places checked`}` : '';
  const pill = <Text style={{ backgroundColor: tone.bg, color: tone.ink, borderRadius: 10, overflow: 'hidden', paddingHorizontal: 12, paddingVertical: 8, fontSize: 15, fontWeight: '700' }}>{summary.meaning}</Text>;

  if (at != null && places[at]) {
    const p = withText(places[at]);
    const go = (d: number) => { setAt((at + d + places.length) % places.length); setCtx(false); setEx(splitRef(places[(at + d + places.length) % places.length].ref).tractate); };
    return (
      <Sheet onClose={onClose} tall>
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Pressable onPress={() => { setAt(null); setCtx(false); }} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={[s.link, { fontSize: 15 }]}>‹ All places</Text></Pressable>
          <Text style={[s.muted, { fontSize: 13 }]}>{at + 1} of {places.length}</Text>
          <Pressable onPress={onClose} accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 22, color: C.muted }}>✕</Text></Pressable>
        </View>
        <Text style={{ fontSize: 22, fontWeight: '700', color: C.ink }}>{p.ref.split(':')[0]}{p.ref === hereRef ? ' · this card' : ''}</Text>
        {pill}
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 10 }}>
          <View style={[s.card, { marginBottom: 0 }]}>
            <Text style={label}>{p.ref}</Text>
            {p.he == null ? <ActivityIndicator color={C.accent} style={{ marginVertical: 16 }} /> : (
              <View style={[s.phraseBox, { marginTop: 4 }]}>
                <HebrewSentence text={p.he} start={p.hlStart} end={p.hlEnd} size={20} />
                <EnglishHtml html={p.enHtml ?? ''} style={{ marginTop: 6 }} />
              </View>
            )}
            {ctx && p.he != null && <FullContext place={p} />}
            <Pressable onPress={() => setCtx(!ctx)} style={[s.ctxBtn, { marginTop: 12, minHeight: 44, justifyContent: 'center' }]}><Text style={s.ctxBtnText}>{ctx ? 'Hide full context ▴' : 'Show full context ▾'}</Text></Pressable>
          </View>
        </ScrollView>
        <View style={[s.row, { gap: 8 }]}>
          <BigBtn title="‹ Previous" onPress={() => go(-1)} />
          <BigBtn title="Next ›" onPress={() => go(1)} kind="strong" />
        </View>
      </Sheet>
    );
  }

  return (
    <Sheet onClose={onClose} tall>
      <SheetHead title={title} sub={sub} onClose={onClose} />
      {pill}
      {data === undefined && <ActivityIndicator color={C.accent} style={{ marginTop: 20 }} />}
      {data === null && <Text style={s.muted}>The places could not be loaded. Check the connection and try again.</Text>}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 6 }}>
        {tractates.map((t) => {
          const isOpen = ex === t.name;
          return (
            <View key={t.name} style={{ backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 12 }}>
              <Pressable onPress={() => setEx(isOpen ? '' : t.name)} accessibilityState={{ expanded: isOpen }} style={[s.row, { minHeight: 48, paddingHorizontal: 12, gap: 8 }]}>
                <Text style={{ flex: 1, fontSize: 16, fontWeight: '600', color: C.ink }}>{t.name}</Text>
                {t.name === here && <Text style={{ backgroundColor: C.accentSoft, color: C.accent, borderRadius: 6, overflow: 'hidden', paddingHorizontal: 7, paddingVertical: 2, fontSize: 11, fontWeight: '700' }}>this tractate</Text>}
                <Text style={{ minWidth: 28, textAlign: 'center', backgroundColor: C.sand, color: '#5E4513', borderRadius: 999, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 2, fontSize: 13, fontWeight: '700' }}>{t.idx.length}</Text>
                <Text style={{ width: 16, color: C.muted }}>{isOpen ? '▴' : '▾'}</Text>
              </Pressable>
              {isOpen && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 12, paddingBottom: 12 }}>
                  {t.idx.map((i) => {
                    const r = splitRef(places[i].ref);
                    const same = t.idx.filter((j) => splitRef(places[j].ref).daf === r.daf).length > 1;
                    const mine = places[i].ref === hereRef;
                    return (
                      <Pressable key={i} onPress={() => setAt(i)} style={({ pressed }) => ({ width: '23%', minHeight: 44, borderWidth: 1.5, borderColor: C.accent, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: mine ? C.accent : '#fff', opacity: pressed ? 0.7 : 1 })}>
                        <Text style={{ fontSize: 15, fontWeight: '700', color: mine ? '#fff' : C.accent }}>{r.daf}{same && r.seg ? `:${r.seg}` : ''}</Text>
                        {mine && <Text style={{ fontSize: 10, fontWeight: '600', color: '#fff' }}>this card</Text>}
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

/** The sentences before and after a place (Sefaria's page, fetched on demand), the place itself highlighted. */
function FullContext({ place }: { place: LexPlace }) {
  const r = splitRef(place.ref);
  const [segs, setSegs] = useState<{ ref: string; he: string; enHtml: string }[] | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    getPage(`${r.tractate} ${r.daf}`)
      .then((p) => on && setSegs(p.segments))
      .catch(() => on && setSegs(null));
    return () => { on = false; };
  }, [place.ref]);
  if (segs === undefined) return <ActivityIndicator color={C.accent} style={{ marginTop: 12 }} />;
  if (!segs || !r.seg) return <Text style={[s.muted, { marginTop: 12 }]}>The full context could not be loaded.</Text>;
  const k = r.seg - 1;
  const show = [k - 2, k - 1, k, k + 1, k + 2].filter((i) => i >= 0 && i < segs.length);
  return (
    <View style={{ marginTop: 12, gap: 6 }}>
      <Text style={label}>Full context · {r.tractate} {r.daf}</Text>
      {show.map((i) => {
        const mine = i === k;
        return (
          <View key={i} style={{ backgroundColor: mine ? '#FFF8DE' : '#fff', borderWidth: 1, borderColor: mine ? '#E8C45A' : C.border, borderRadius: 10, padding: 10, gap: 4 }}>
            {mine ? <HebrewSentence text={place.he ?? segs[i].he} start={place.hlStart} end={place.hlEnd} size={18} /> : <Text style={[s.he, { fontSize: 18, lineHeight: 28, color: C.inkSoft }]}>{segs[i].he}</Text>}
            <EnglishHtml html={mine ? place.enHtml ?? segs[i].enHtml : segs[i].enHtml} style={{ fontSize: 14, lineHeight: 20, color: mine ? C.ink : C.inkSoft }} />
          </View>
        );
      })}
    </View>
  );
}

// ---------- a source not checked yet (grey badge) ----------
export function NotCheckedSheet({ source, onClose }: { source: string; onClose: () => void }) {
  return (
    <Sheet onClose={onClose}>
      <SheetHead title={source} left={<SrcBadge name={source} tone="none" />} onClose={onClose} />
      <View style={[s.card, { marginBottom: 0 }]}>
        <Text style={[s.body, { fontSize: 15, lineHeight: 21 }]}>Not checked yet. This source has not been compared for this word: there is nothing to show for it now. It will be filled in by the next comparison run.</Text>
      </View>
      <BigBtn title="Got it" onPress={onClose} />
    </Sheet>
  );
}

// ---------- 📖 Dictionary (learners: Frank | Jastrow) ----------
export function DictionarySheet({ ev, word, onClose }: { ev: LexEvidence; word: string; onClose: () => void }) {
  const { width } = useWindowDimensions();
  const frank = ev.frank?.find((f) => f.crop) ?? ev.frank?.[0];
  const has = { Frank: !!frank, Jastrow: !!ev.jas };
  const [tab, setTab] = useState<'Frank' | 'Jastrow'>(has.Frank ? 'Frank' : 'Jastrow');
  const boxW = Math.min(width - 64, 520);
  return (
    <Sheet onClose={onClose} tall>
      <SheetHead title="Dictionary" sub={word} onClose={onClose} />
      {has.Frank && has.Jastrow && (
        <View style={{ flexDirection: 'row', backgroundColor: '#F1EDE4', borderRadius: 10, padding: 3 }}>
          {(['Frank', 'Jastrow'] as const).map((k) => (
            <Pressable key={k} onPress={() => setTab(k)} style={{ flex: 1, minHeight: 34, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: tab === k ? '#fff' : 'transparent' }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: C.ink }}>{k}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 8 }}>
        {tab === 'Frank' && frank && (
          <View style={[s.card, { marginBottom: 0, gap: 8 }]}>
            <Text style={label}>Frank · page {frank.page}</Text>
            {frank.crop ? (
              <Image source={{ uri: preparedUrl(frank.crop.file) }} accessibilityLabel={`Frank, entry ${frank.head}`} style={{ width: boxW, height: (boxW * frank.crop.h) / frank.crop.w, borderRadius: 4, backgroundColor: '#EFE8D4' }} resizeMode="contain" />
            ) : (
              <View style={{ gap: 4 }}>
                <Text style={{ fontSize: 20, color: C.ink, textAlign: 'right' }}>{frank.head}</Text>
                {frank.senses.map((x) => <Text key={x.n} style={s.body}>{x.n}. {x.en}</Text>)}
              </View>
            )}
          </View>
        )}
        {tab === 'Jastrow' && ev.jas && (
          <View style={[s.card, { marginBottom: 0, gap: 6 }]}>
            <Text style={label}>Jastrow · {ev.jas.headword}</Text>
            {ev.jas.senses.map((x) => (
              <Text key={x.n} style={[s.body, { fontSize: 15, lineHeight: 21 }, x.n === ev.jas!.sense && { backgroundColor: C.hl }]}>{x.n}. {x.text}</Text>
            ))}
          </View>
        )}
      </ScrollView>
      <BigBtn title="Close" onPress={onClose} />
    </Sheet>
  );
}
