// Reviewer tutorial: one feature per step, with a real screenshot of the app (feature outlined in red).
// Screenshots: public/data/tutorial/*.jpg (made with the test browser from the real app).
import React, { useEffect, useState } from 'react';
import { Image, Linking, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { C, s } from '../components/ui';
import { preparedUrl } from '../lib/lexicon';
import { ZoomViewer } from '../components/ZoomViewer';

type Step = { img: string; title: string; text: string[] };
const STEPS: Step[] = [
  { img: '01-home', title: 'Welcome', text: [
    'As a reviewer, you check the meaning of each word against the sources, then confirm it.',
    'Core words are taught to learners only once confirmed. Daf terms are shown either way, marked ✓ Reviewed or Not yet reviewed.',
    'This tutorial shows each feature in turn. Use Next ›.'] },
  { img: '02-search', title: 'Search any word', text: [
    'Type Aramaic (with or without vowels), English, or a Core number.',
    'Tap a result to open its card. Your review list is not lost.'] },
  { img: '03-progress', title: 'Progress', text: [
    'How many words are reviewed in what you selected below.',
    '“Confirmed as proposed / changed” shows how often the proposed meaning was right. ⚑ counts your doubts.'] },
  { img: '04-filters', title: 'Build a review list', text: [
    'Type: ★ Core words, daf terms, or both. Tractate and Daf: only the words of that tractate or daf (Core words included).',
    'Status: To review, Sources differ, ⚑ Doubts, Reviewed, Has a note. Then Start review.',
    'Tip: start with “Sources differ”, where your judgement matters most.'] },
  { img: '05-card', title: 'The card', text: [
    'On top: ★ Core with its level and number, or the daf of a daf term.',
    'Below it: Not reviewed yet, or ✓ Reviewed with the date.'] },
  { img: '06-sentence', title: 'The sentence', text: [
    'The word highlighted in its sentence, with the English translation.',
    'Another › shows another sentence. All places › lists every place of the word in the Bavli, sorted by meaning.'] },
  { img: '07-meanings', title: 'Main meaning and badges', text: [
    'Each meaning shows which sources support it.',
    'Green ✓ agrees · yellow ≈ only in the explanation · orange ✗ another meaning in this sentence · grey ○ not checked yet.'] },
  { img: '08-badge-panel', title: 'Tap a badge', text: [
    'You see exactly what that source says, with its own words highlighted.',
    'Dictionaries show the whole entry and the matching sense.'] },
  { img: '09-legend', title: 'ⓘ Badges', text: [
    'The legend of the colours, any time.',
    'For the full method: “How meanings are checked” on the Verify home.'] },
  { img: '10-own-why', title: 'Choose, or type your own', text: [
    'Tap the right meaning. Nothing is chosen for you on a new card.',
    'If none fits, type your own. When the meaning changes, “Why was it wrong?” (private) helps improve the app.'] },
  { img: '11-other', title: 'Other meanings', text: [
    'Meanings the word has elsewhere in the Bavli. Tap the reference to see that sentence.',
    'Keep up to 2. A kept meaning is taught and tested, in its own sentence.'] },
  { img: '12-add-meaning', title: '+ Add another meaning', text: [
    'Type the meaning, then choose its sentence: a suggested place, or any daf where the word appears.',
    'A sentence is required, so learners always see the meaning in context.'] },
  { img: '13-notes', title: 'Notes', text: [
    'Note on a meaning: learners see an ⓘ next to that meaning and tap it to read the note.',
    'Note for the card: 🔒 private, for you and the other reviewers. Notes save on their own (✓ Saved); ✎ to edit.'] },
  { img: '14-doubt', title: '⚑ Doubt', text: [
    'Something bothers you? Turn on ⚑ Doubt, with an optional reason.',
    'It is only a flag for you: find the word again with the “⚑ Doubts” filter. Learners never see it.'] },
  { img: '15-confirm', title: 'Skip or Confirm', text: [
    '✓ Confirm reviews the card with everything on it, then moves to the next word.',
    'Skip › moves on without deciding. ❚❚ Pause and ‹ › at the top.'] },
  { img: '16-all-places', title: 'All places', text: [
    'Every place of the word in the Bavli, by meaning, then by tractate and daf.',
    'Tap a daf to read that sentence, and “Show full context” for the sentences around it.'] },
  { img: '17-learn-edit', title: '✎ Edit while learning', text: [
    'On every Learn and Test card, ✎ Edit opens the same card.',
    'After Confirm you come back to the same question.'] },
  { img: '18-daf-term', title: 'Daf terms', text: [
    'The same card for words of a daf. Their meaning comes from Sefaria’s translation of the sentence.',
    'Grey ○ badges: the other sources are not compared yet. “✓ via Core N°…” means the word is already validated elsewhere.'] },
];

// The same tutorial as an animated film with music. Played in the app from the MP4 when it is in
// public/data/tutorial/; until then the button opens the film's page on Claude.
const VIDEO_FILE = 'tutorial/reviewer-tutorial.mp4';
const FILM_PAGE = 'https://claude.ai/artifact/PfXgTiemPEbTwdfSbkv1Au';

function VideoPlayer({ onClose }: { onClose: () => void }) {
  return (
    <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: '#000', zIndex: 20, justifyContent: 'center' }}>
      {React.createElement('video', {
        src: preparedUrl(VIDEO_FILE), controls: true, autoPlay: true, playsInline: true,
        style: { width: '100%', height: '100%', objectFit: 'contain', backgroundColor: '#000' },
      })}
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close the video"
        style={{ position: 'absolute', top: 12, right: 12, minHeight: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.9)', justifyContent: 'center' }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: '#1F2430' }}>✕ Close</Text>
      </Pressable>
    </View>
  );
}

export default function TutorialScreen({ onDone, onMethod }: { onDone: () => void; onMethod: () => void }) {
  const [i, setI] = useState(0);
  const [big, setBig] = useState(false); // screenshot opened full screen
  const { width, height } = useWindowDimensions();
  const st = STEPS[i];
  const last = i === STEPS.length - 1;
  // Split screen: the explanation on the left, the screenshot on the right, as large as the screen allows.
  // Picture height = the whole area between the progress bar and the buttons; its width follows (420 x 900 shots),
  // but leaves the text at least 38% of the width.
  const PAD = 12;
  const areaH = Math.max(240, height - 140); // minus the progress line and the bottom buttons
  const imgW = Math.max(120, Math.min((areaH * 420) / 900, (width - PAD * 3) * 0.62));
  const imgH = (imgW * 900) / 420;
  const narrow = width < 600;
  const [hasVideo, setHasVideo] = useState(false);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    fetch(preparedUrl(VIDEO_FILE), { method: 'HEAD' })
      .then((r) => setHasVideo(r.ok && (r.headers.get('content-type') || '').startsWith('video')))
      .catch(() => {});
  }, []);
  const watch = () => (hasVideo ? setPlaying(true) : Linking.openURL(FILM_PAGE));
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ paddingHorizontal: PAD, paddingTop: 10, gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={[s.muted, { fontSize: 13 }]}>Step {i + 1} of {STEPS.length}</Text>
          <Pressable onPress={watch} accessibilityRole="button" accessibilityLabel="Watch the tutorial as a video"
            style={{ minHeight: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: C.accent, justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontSize: 14, fontWeight: '700' }}>▶ Watch the video</Text>
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', gap: 3 }}>
          {STEPS.map((_, k) => <View key={k} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: k <= i ? C.accent : '#E2DCCF' }} />)}
        </View>
      </View>
      <View style={{ flex: 1, flexDirection: 'row', gap: PAD, padding: PAD }}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 10, paddingBottom: 8 }}>
          <Text style={[s.h1, narrow && { fontSize: 21, lineHeight: 26 }]}>{st.title}</Text>
          {st.text.map((t, k) => <Text key={k} style={[s.body, { fontSize: narrow ? 15 : 17, lineHeight: narrow ? 21 : 25 }]}>{t}</Text>)}
          {last && (
            <Pressable onPress={onMethod} style={{ marginTop: 4, minHeight: 36, justifyContent: 'center' }}>
              <Text style={{ color: C.accent, fontSize: 15, fontWeight: '700' }}>Read “How meanings are checked” ›</Text>
            </Pressable>
          )}
        </ScrollView>
        <Pressable onPress={() => setBig(true)} accessibilityRole="imagebutton" accessibilityLabel={`Screenshot: ${st.title}. Tap to enlarge`} style={{ width: imgW, alignItems: 'center' }}>
          <Image source={{ uri: preparedUrl(`tutorial/${st.img}.jpg`) }}
            style={{ width: imgW, height: Math.min(imgH, areaH), borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: '#fff' }} resizeMode="contain" />
          <Text style={[s.muted, { fontSize: 12, marginTop: 4 }]}>Tap to enlarge</Text>
        </Pressable>
      </View>
      {playing && <VideoPlayer onClose={() => setPlaying(false)} />}
      {big && <ZoomViewer title={st.title} uri={preparedUrl(`tutorial/${st.img}.jpg`)} imgW={420} imgH={900} label={`Screenshot: ${st.title}`} onClose={() => setBig(false)} />}
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 18, borderTopWidth: 1, borderTopColor: C.border }}>
        <Pressable onPress={() => setI(Math.max(0, i - 1))} disabled={i === 0} style={{ flex: 1, minHeight: 52, borderRadius: 12, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center', opacity: i === 0 ? 0.4 : 1 }}>
          <Text style={{ color: C.accent, fontSize: 16, fontWeight: '600' }}>‹ Back</Text>
        </Pressable>
        <Pressable onPress={() => (last ? onDone() : setI(i + 1))} style={{ flex: 2, minHeight: 52, borderRadius: 12, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>{last ? 'Start reviewing' : 'Next ›'}</Text>
        </Pressable>
      </View>
    </View>
  );
}
