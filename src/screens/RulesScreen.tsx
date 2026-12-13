import React, { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Card, s } from '../components/ui';
import type { Profile } from '../lib/progress';
import { CHECK_GAPS, getStudy, READY_SHARE, Study } from '../lib/study';

/** "How it works": every rule of the app, with the user's current settings. */
export default function RulesScreen({ profile }: { profile: Profile }) {
  const [st, setSt] = useState<Study | null>(null);
  useEffect(() => {
    getStudy(profile.id).then(setSt);
  }, [profile.id]);
  if (!st) return null;
  const c = st.core;
  const d = st.daf;
  const days = (n: number) => (n === 1 ? 'every day' : `every ${n} days`);

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.pad}>
      <Text style={s.h1}>How it works</Text>
      <Text style={[s.muted, { marginBottom: 10 }]}>The numbers in bold are your current settings; you can change them in each section’s ⚙ Settings.</Text>

      <Section title="Two sections">
        <P><B>★ Core vocabulary</B>: the 500 key words and expressions of the Gemara, learnt a few at a time in cycles. Only the words the editor has reviewed are taught; the others come as they are verified.</P>
        <P><B>This daf</B>: the key terms of the page you are studying, chosen by the subjects discussed. You stay on a daf until you choose another.</P>
      </Section>

      <Section title="A word’s journey">
        <P>1. <B>New</B>: shown in the lesson (word, meaning, a short sentence, the full section on request).</P>
        <P>2. <B>Multiple choice</B>: until it has <B>{c.mcq}</B> (core) / <B>{d.mcq}</B> (daf) correct answers on different days.</P>
        <P>3. <B>Typed answer</B> in English: mastered after <B>{c.typed}</B> (core) / <B>{d.typed}</B> (daf) / <B>{d.typedEssential}</B> (Essential daf terms) correct answers on different days. Only typed answers count toward mastery.</P>
        <P>4. <B>Mastered</B>: it comes back as a check-up after {CHECK_GAPS.join(', then ')} days.</P>
        <P>A correct answer counts at most once a day per word. A <B>wrong</B> answer starts the count of its stage again; two wrong typed answers in a row send the word back to multiple choice. A <B>close</B> answer (a synonym or near meaning) neither advances nor resets the count. A mastered word answered wrong goes back to typed answers.</P>
        <P><B>I don’t know</B>: shows the answer with its sentence and translation. It counts as not known yet (like a wrong answer: the word comes back sooner), not as a free pass.</P>
        <P>Typed answers are compared with Sefaria’s English (and the accepted answers of the word list); small spelling mistakes are accepted. When the answer is not identical, Claude judges whether it is exact, close or wrong. French answers are accepted too.</P>
      </Section>

      <Section title="Words with several meanings">
        <P>When the editor kept other meanings of a word (at most 2 besides the main one), each is taught and tested, always in its own sentence: translated in the lesson, in Aramaic only in tests.</P>
        <P>The main meaning comes first. Each other meaning joins once the main one has had a correct typed answer, then follows the same steps (multiple choice, then typed), in the same cycle: the word takes one place in the active set and one question per test (“Meaning 2 of 3”).</P>
        <P>The word’s other meanings are never offered as wrong choices. Typing another meaning of the word counts as close, with an explanation.</P>
        <P><B>Mastery check</B>: when every meaning is done, one question asks them all at once, one sentence each (“What does it mean in each sentence?”). The word is mastered only when the check is passed; a missed meaning goes back to practice, then the check comes back. Check-ups of such a word are a mastery check too.</P>
      </Section>

      <Section title="Core vocabulary: which words each test takes">
        <P>You learn <B>{c.active}</B> words at a time (the active set), in cycles of <B>{c.cycleDays}</B> days, with a test <B>{days(c.every)}</B>.</P>
        <P>Each test asks every active word not yet mastered, plus <B>{c.checkups}</B> mastered words as check-ups (due ones first, then those you have not seen for longest).</P>
        <P>A word stays active until it is mastered. At the end of a cycle (or as soon as every active word is mastered), the mastered words leave and only their places get new words: first words already met but not mastered, then new words, those on your current daf first, then in list order.</P>
        <P>Each word is shown in a sentence from your daf when it appears there; otherwise in a sentence found with Sefaria’s search in the Talmud Bavli.</P>
      </Section>

      <Section title="This daf: which terms each test takes">
        <P>Each test takes <B>{d.perTest}</B> terms, <B>{days(d.every)}</B>: about half new terms (in teaching order) and half terms in progress (Essential first, then the weakest). When one group runs short, the other fills the test.</P>
        <P>Each test also re-asks <B>{d.checkups}</B> mastered term{d.checkups === 1 ? '' : 's'} of this daf as a check-up.</P>
        <P>Teaching order: the Essential terms of every sugya first (one sugya after the other), then Important, then Useful. Within a level, the best-ranked first. A term you already mastered on another daf is not taught again as new.</P>
      </Section>

      <Section title="This daf: results">
        <P><B>Mastery</B>: terms mastered ÷ terms tested. <B>Coverage</B>: terms tested ÷ all key terms of the daf. <B>Essential terms mastered</B>. <B>Recent accuracy</B>: your last 3 tests on the daf. <B>Days on this daf</B>.</P>
        <P>When <B>{Math.round(READY_SHARE * 100)}%</B> of the Essential terms are mastered, the app suggests you could move on (a hint only). When you change daf, its results are kept in the list of dafim studied.</P>
      </Section>

      <Section title="How the key terms of a daf are chosen">
        <P>Claude reads the whole daf (Aramaic and Sefaria’s English), splits it into its sugyot (the Mishna is its own sugya) and, for each sugya, picks the terms a student needs to follow that discussion: the action or ruling in dispute, the objects discussed, the phrases that separate one case from another, and the concept behind a ruling. Terms are whole expressions of 1 to 5 words.</P>
        <P>Each term gets a level: <B>Essential</B> (you cannot follow the sugya without it), <B>Important</B> (helps follow the argument) or <B>Useful</B> (secondary; general Gemara phrasing such as קָא סָלְקָא דַּעְתָּךְ is always here).</P>
        <P>Ranking on the daf: level first, then how often the term appears in the tractate, then in the whole Talmud (counted in Sefaria’s full export of the Bavli).</P>
        <P>Left out: proper names, the core words on their own, and any term whose Aramaic or English is not found word for word in Sefaria, or whose English is cut in the middle of a phrase or is too long for the term.</P>
        <P>Labels: <B>Aramaic / Hebrew / both</B> for each term (for core words, from the word list); <B>Rashi · Tosafot</B> for a core word that appears fewer than 100 times in the Bavli and at least 3 times more often (per word of text) in Rashi and Tosafot.</P>
      </Section>

      <Section title="Translations and sources">
        <P><B>Texts</B>: Sefaria. The Aramaic of each page comes from Sefaria’s official export (checked against Sefaria’s site), the English from Sefaria’s site, page by page.</P>
        <P><B>English</B>: the William Davidson Talmud (Koren–Steinsaltz), copied word for word: the code checks that every meaning and every sentence appears exactly in Sefaria’s English. The <B>bold</B> is the literal translation; normal type is Steinsaltz’s explanation. The meaning of a word is taken from the bold when possible.</P>
        <P><B>How the meaning is found, word by word</B>: Claude matches each Aramaic word of the short sentence with the bold pieces of Sefaria’s English that translate it. Starting from the first bold piece of the expression, the app looks at the next bold piece forward and backward: it is taken if it translates a word of the expression; after an unrelated piece, one more is checked; the search stops at two unrelated pieces in a row or at the end of the sentence. The explanation between two pieces is kept (“<B>What is</B> the practical <B>difference between</B>”); an unrelated piece in between is left out (“… ”); a bold piece that also translates the next word is cut (“But didn’t” for וְהָא, not “But didn’t you say”).</P>
        <P><B>The highlighted words</B> in the short sentence are exactly those pieces, and only they.</P>
        <P><B>Two answers and the neighbouring words</B>: Claude gives the exact words that translate the expression directly, and the word-by-word reading checks them. Claude also gives the translation of the word just before and just after the expression: the meaning may not contain them, nor a name. A <B>statistical aligner</B> gives an independent vote, without AI: by counting over the whole Talmud which words of Steinsaltz’s bold (literal) English go with each Aramaic word, it flags a meaning that contains a word belonging to a neighbouring word, or that leaves out a word of the expression. Any disagreement or doubt sends the card to the review below.</P>
        <P><B>Checked at other places</B>: each expression is also looked up at up to 20 other places in the Talmud (from Sefaria’s full export, spread over the tractates). With 4 places or more, a meaning that is not the usual one is reviewed; with 1 to 3 places, the meaning is confirmed if they all agree and reviewed if one differs.</P>
        <P><B>Review</B>: Claude looks at the sentence, the other places, <B>Jastrow’s dictionary</B> and <B>Steinsaltz’s modern Hebrew</B> translation of the section (both on Sefaria), then decides: the meaning is right here (“Also often: …” shows the usual meaning when it is a different sense), or it was an error and is corrected from the sentence, or two meanings are possible (⚠ “2 possible meanings”). “✓ Confirmed by Jastrow’s dictionary” shows when the dictionary supports the meaning kept.</P>
        <P><B>In tests</B>: the meaning here is correct; when there are 2 possible meanings, both are correct; the usual meaning elsewhere counts as close (no change).</P>
        <P><B>Review</B>: the app’s editor checks every word against the sources. Core words are taught only once reviewed. Daf terms are shown either way, marked <B>✓ Reviewed</B> or <B>Not yet reviewed</B>: a term counts as reviewed when the editor reviewed it on this daf, or when the same word was validated elsewhere (in Core or on another daf) and Sefaria’s meaning here is one of its validated meanings. The reviewed meaning is the meaning, in the cards and in the tests.</P>
        <P><B>French</B> (optional): Google Translate of Sefaria’s English, keeping the bold and the highlight, so the French meaning is the highlighted part of the French sentence. It is a machine translation and can pick the wrong sense.</P>
        <P><B>⚠</B> marks a doubt: the English meaning came from Sefaria’s explanation rather than the bold; it came from the word list rather than Claude’s choice; part of the expression seems translated further away (the meaning may be incomplete); a bold piece also translates a neighbouring word; two meanings are possible; the French meaning was translated outside the sentence; or the short sentence could not be verified.</P>
        <P>Licence: Sefaria texts and the William Davidson English are CC-BY-NC — personal, non-commercial use.</P>
      </Section>

      <Section title="Last 6 days">
        <P>Sunday to Friday (Shabbat is not counted). Each test due that day is a circle: <B>blue</B> for This daf, <B>gold</B> for Core vocabulary; outlined until done, filled once done. Tests are due from your first test of each section, every X days as set in ⚙ Settings.</P>
        <P>The day is <B>green</B> when all its tests are done, <B>yellow</B> when some are, <B>red</B> when none are (today stays neutral until you do one).</P>
      </Section>
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <Text style={s.h2}>{title}</Text>
      <View style={{ gap: 8 }}>{children}</View>
    </Card>
  );
}
const P = ({ children }: { children: React.ReactNode }) => <Text style={s.body}>{children}</Text>;
const B = ({ children }: { children: React.ReactNode }) => <Text style={{ fontWeight: '700' }}>{children}</Text>;
