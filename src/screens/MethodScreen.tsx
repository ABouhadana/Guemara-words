// "How meanings are checked": the method in plain words, for a reviewer (Verify, editor mode).
import React from 'react';
import { ScrollView, Text, View } from 'react-native';
import { C, s } from '../components/ui';
import { SrcBadge } from './LexPanels';

function H({ children }: { children: React.ReactNode }) {
  return <Text style={[s.h2, { marginTop: 18, marginBottom: 6 }]}>{children}</Text>;
}
function P({ children }: { children: React.ReactNode }) {
  return <Text style={[s.body, { fontSize: 15, lineHeight: 22, marginBottom: 6 }]}>{children}</Text>;
}
function B({ children }: { children: React.ReactNode }) {
  return <Text style={{ fontWeight: '700' }}>{children}</Text>;
}
function Row({ left, children }: { left: React.ReactNode; children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', marginBottom: 10 }}>
      <View style={{ width: 118, alignItems: 'flex-start' }}>{left}</View>
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}
function Example({ he, en, children }: { he: string; en: string; children: React.ReactNode }) {
  return (
    <View style={{ backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 10, marginTop: 4, gap: 2 }}>
      <Text style={{ fontSize: 13, color: C.muted }}>Example</Text>
      <Text style={{ fontSize: 20, color: C.ink, writingDirection: 'rtl', textAlign: 'left' }}>{he}</Text>
      <Text style={{ fontSize: 15, color: C.ink, fontWeight: '600' }}>“{en}”</Text>
      <Text style={{ fontSize: 14, color: C.inkSoft, lineHeight: 20 }}>{children}</Text>
    </View>
  );
}

export default function MethodScreen() {
  return (
    <ScrollView style={s.screen} contentContainerStyle={[s.pad, { paddingBottom: 40 }]}>
      <Text style={s.h1}>How meanings are checked</Text>
      <P>Every word’s meaning is compared with several independent sources. The app shows you who agrees and who doesn’t; <B>you decide</B>.</P>

      <H>1 · The sources</H>
      <Row left={<SrcBadge name="Sefaria" tone="agree" />}><P>The Koren-Steinsaltz English of the sentence. <B>Bold</B> = the literal translation; the rest is explanation.</P></Row>
      <Row left={<SrcBadge name="Steinsaltz HE" tone="agree" />}><P>Rabbi Steinsaltz’s Hebrew explanation of the same sentence.</P></Row>
      <Row left={<SrcBadge name="ArtScroll" tone="agree" />}><P>ArtScroll’s translation of the same passage (from your recordings).</P></Row>
      <Row left={<SrcBadge name="Jastrow" tone="agree" />}><P>Jastrow’s dictionary. Strongest when the sense it gives cites this very page.</P></Row>
      <Row left={<SrcBadge name="Frank" tone="agree" />}><P>Frank’s <Text style={{ fontStyle: 'italic' }}>Practical Talmud Dictionary</Text>. Only an entry with the exact same letters and vowels counts.</P></Row>
      <Row left={<SrcBadge name="Aligner" tone="agree" />}><P>Not a source: statistics over the whole Bavli (no AI) confirming that we picked the right English words in Sefaria’s sentence.</P></Row>

      <H>2 · “All sources agree” counts families</H>
      <P>Sefaria, Steinsaltz HE and the aligner all come from Steinsaltz, so together they count as <B>one family</B>. The others are ArtScroll, Jastrow and Frank.</P>
      <P>A meaning is <B>confirmed</B> when at least <B>2 families</B> agree and none gives another meaning in this sentence. Confirmed by the Steinsaltz family only → a warning on the card.</P>

      <H>3 · The badges</H>
      <P>Tap any badge on a card to see exactly what that source says.</P>
      <Row left={<SrcBadge name="Sefaria" tone="agree" />}>
        <P><B>Green ✓ · agrees</B>: the source gives this meaning, literally.</P>
        <Example he="מַאי?" en="What? Which?">Beitzah 3b — Sefaria, Steinsaltz HE, ArtScroll, Jastrow and Frank all agree.</Example>
      </Row>
      <Row left={<SrcBadge name="Steinsaltz HE · context" tone="partial" />}>
        <P><B>Yellow ≈ · context</B>: the meaning appears only in the source’s explanation, not in its literal translation. It counts, but it is weaker. An explanation that only repeats the word does not count.</P>
        <Example he="הֵיכִי" en="How?">Berakhot 30a — Steinsaltz explains it with other words: “how should he say” (כיצד יאמר).</Example>
      </Row>
      <Row left={<SrcBadge name="Jastrow" tone="differ" />}>
        <P><B>Orange ✗ · differs</B>: the source gives <B>another meaning in this same sentence</B>. Look closely.</P>
        <Example he="וְהָא" en="But isn’t it the case that">Berakhot 27b — Jastrow and Frank say “behold”.</Example>
      </Row>
      <Row left={<SrcBadge name="Sefaria" tone="alt" />}>
        <P><B>White · another meaning elsewhere</B>: the word means something else in other places of the Bavli. You may keep it as a second meaning.</P>
        <Example he="יָדַע" en="He knew">Taanit 12b — “know how to”.</Example>
      </Row>
      <Row left={<SrcBadge name="ArtScroll" tone="none" />}>
        <P><B>Grey ○ · not checked yet</B>: this source was not compared for this word (daf terms until their comparison run; ArtScroll where there is no recording).</P>
      </Row>

      <H>4 · Every badge is backed by a quote</H>
      <P>A source only gets a badge when its own words are quoted, and the app rejects a quote that is not really in that source. That quote is what you see when you tap the badge.</P>

      <H>5 · Places and dictionaries</H>
      <P><B>All places ›</B> lists every place of the word in the Bavli, sorted by meaning, with how often each meaning occurs. <B>Same meaning in N of M places</B> tells you how usual the main meaning is.</P>

      <H>6 · What you decide</H>
      <P><B>Main meaning</B>: tap one (or type your own), then <B>✓ Confirm</B>. If you change it, say why in “Why was it wrong?” (private).</P>
      <P><B>Other meanings</B>: keep up to <B>2</B>, each with its sentence. Kept = taught and tested.</P>
      <P><B>Notes</B>: one on each meaning (learners see an ⓘ next to the meaning) and one for the whole card (🔒 private, for reviewers only). They save on their own; ✎ to edit.</P>
      <P><B>⚑ Doubt</B>: a flag to find the word again later. Never shown to learners.</P>
      <P><B>What learners get</B>: a Core word is taught only once confirmed. A daf term is shown either way, marked ✓ Reviewed or Not yet reviewed.</P>
    </ScrollView>
  );
}
