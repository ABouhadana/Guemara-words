import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, ViewStyle } from 'react-native';
import type { WordEntry } from '../lib/words';
import type { Source } from '../lib/sefaria';
import { tagFor, Lang, Src } from '../data/word-tags';
import { shortPhrase } from '../lib/shared';
import { decodeEntities } from '../lib/hebrew';
import type { WordProgress } from '../lib/progress';
import { stageOf, stageText } from '../lib/study';
import { applyReview, ReviewEntry, reviewKey, Reviews, saveReview, stillValid, Verdict } from '../lib/corrections';

export const C = {
  bg: '#F7F3EA',
  card: '#FFFFFF',
  ink: '#1F2430',
  muted: '#6B6F7B',
  accent: '#1B2A4E',
  accentSoft: '#E6E9F1',
  gold: '#B8862B',
  good: '#2F855A',
  mid: '#C77D12',
  bad: '#C53030',
  hl: '#FCE7A8',
  border: '#E4DED0',
  // softer shades of the colours above (verification of the Lexique)
  inkSoft: '#4A5263',
  goodSoft: '#E6F2EA',
  goodInk: '#22663F',
  goodPale: '#F2F8F4',
  goodLine: '#BFDCC9',
  warnSoft: '#FDF1DE',
  warnInk: '#8A5308',
  accentPale: '#F1F6FC',
  accentLine: '#C9D8EE',
  sand: '#F3ECDD',
  sandInk: '#7A5A1E',
  sandPale: '#FAF6EE',
  sandLine: '#E2D6BC',
  // source badges: partial agreement (yellow) and alternate meanings (white, brown border)
  partSoft: '#FBF1C2',
  partInk: '#6B5300',
  altInk: '#5E4513',
  altLine: '#B89B62',
};

export function Button({ title, onPress, kind = 'primary', disabled, style, textColor }: {
  title: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'ghost'; disabled?: boolean; style?: ViewStyle; textColor?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        s.btn,
        kind === 'secondary' && s.btnSecondary,
        kind === 'ghost' && s.btnGhost,
        (pressed || disabled) && { opacity: 0.6 },
        style,
      ]}
    >
      <Text style={[s.btnText, kind !== 'primary' && { color: C.accent }, !!textColor && { color: textColor }]}>{title}</Text>
    </Pressable>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Loading({ message }: { message: string }) {
  return (
    <View style={s.center}>
      <ActivityIndicator size="large" color={C.accent} />
      <Text style={[s.muted, { marginTop: 16, textAlign: 'center' }]}>{message}</Text>
    </View>
  );
}

/** Phrase araméenne avec le mot surligné. */
export function HebrewSentence({ text, start, end, size = 22 }: { text: string; start?: number; end?: number; size?: number }) {
  const has = start != null && end != null && end > start;
  return (
    <Text style={[s.he, { fontSize: size, lineHeight: size * 1.6 }]}>
      {has ? (
        <>
          {text.slice(0, start)}
          <Text style={s.hl}>{text.slice(start, end)}</Text>
          {text.slice(end)}
        </>
      ) : (
        text
      )}
    </Text>
  );
}

/** Where the quotes (marks) are in a text: lower case, quotes, spaces and Hebrew vowels ignored. */
export function findMarks(text: string, marks: string[]): [number, number][] {
  const norm = (x: string) => {
    let t = '';
    const map: number[] = [];
    let space = true;
    for (let i = 0; i < x.length; i++) {
      let c = x[i];
      if (/[֑-ׇ]/.test(c)) continue; // vowels and cantillation
      c = c.replace(/[’‘]/, "'").replace(/[“”]/, '"').toLowerCase();
      if (/\s/.test(c) || c === '[' || c === ']') {
        if (space) continue;
        c = ' ';
        space = true;
      } else space = false;
      t += c;
      map.push(i);
    }
    return { t, map };
  };
  const T = norm(text);
  const out: [number, number][] = [];
  for (const m of marks) {
    const q = norm(m.replace(/<[^>]+>/g, '')).t.trim().replace(/^["'(]+|["'.,!?)]+$/g, '').trim();
    if (q.length < 2) continue;
    const at = T.t.indexOf(q);
    if (at < 0) continue;
    out.push([T.map[at], T.map[at + q.length - 1] + 1]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** A text with the given quotes highlighted (Hebrew: pass rtl). */
export function MarkedText({ text, marks, style, rtl }: { text: string; marks: string[]; style?: object; rtl?: boolean }) {
  const r = findMarks(text, marks);
  const parts: { t: string; m: boolean }[] = [];
  let last = 0;
  for (const [a, b] of r) {
    if (a < last) continue;
    if (a > last) parts.push({ t: text.slice(last, a), m: false });
    parts.push({ t: text.slice(a, b), m: true });
    last = b;
  }
  if (last < text.length) parts.push({ t: text.slice(last), m: false });
  return (
    <Text style={[rtl ? s.he : s.en, style]}>
      {parts.map((p, i) => (p.m ? <Text key={i} style={s.hl}>{p.t}</Text> : p.t))}
    </Text>
  );
}

/** Anglais de Sefaria : le gras (traduction littérale) est rendu en gras ; `marks` : passages surlignés. */
export function EnglishHtml({ html, style, marks }: { html: string; style?: object; marks?: string[] }) {
  const parts: { t: string; b: boolean }[] = [];
  const re = /<(b|strong)>(.*?)<\/\1>/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const clean = (x: string) => x.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  while ((m = re.exec(html))) {
    if (m.index > last) parts.push({ t: clean(html.slice(last, m.index)), b: false });
    parts.push({ t: clean(m[2]), b: true });
    last = m.index + m[0].length;
  }
  if (last < html.length) parts.push({ t: clean(html.slice(last)), b: false });
  if (marks?.length) {
    // split the parts where a quote starts or ends
    const full = parts.map((p) => p.t).join('');
    const ranges = findMarks(full, marks);
    const pieces: { t: string; b: boolean; m: boolean }[] = [];
    let pos = 0;
    for (const p of parts) {
      const cuts = new Set([0, p.t.length]);
      for (const [a, b] of ranges) for (const x of [a - pos, b - pos]) if (x > 0 && x < p.t.length) cuts.add(x);
      const cs = [...cuts].sort((a, b) => a - b);
      for (let k = 0; k < cs.length - 1; k++) {
        const at = pos + cs[k];
        pieces.push({ t: p.t.slice(cs[k], cs[k + 1]), b: p.b, m: ranges.some(([a, b]) => at >= a && at < b) });
      }
      pos += p.t.length;
    }
    return (
      <Text style={[s.en, style]}>
        {pieces.map((p, i) => (
          <Text key={i} style={[p.b ? { fontWeight: '700' } : null, p.m ? { backgroundColor: C.hl } : null]}>{p.t}</Text>
        ))}
      </Text>
    );
  }
  return (
    <Text style={[s.en, style]}>
      {parts.map((p, i) => (
        <Text key={i} style={p.b ? { fontWeight: '700' } : undefined}>{p.t}</Text>
      ))}
    </Text>
  );
}

export function SourceNote({ source, refText }: { source: Source; refText?: string }) {
  return (
    <Text style={s.source}>
      {refText ? `${refText} · ` : ''}Source: Sefaria.org — {source.heVersion}; English translation: {source.enVersion} ({source.enLicense}, personal non-commercial use). French: machine translation.
    </Text>
  );
}

// ---------- étiquettes (langue, origine) ----------
const LANG_STYLE: Record<Lang, { label: string; fg: string; bg: string }> = {
  ar: { label: 'Aramaic', fg: '#0F5E57', bg: '#D5F2EC' },
  he: { label: 'Hebrew', fg: '#33317F', bg: '#E2E4FB' },
  both: { label: 'Hebrew and Aramaic', fg: '#6A2A8C', bg: '#F1E4F8' },
};
const SRC_STYLE: Record<Src, { label: string; fg: string; bg: string; border: string }> = {
  rashi: { label: 'Rashi', fg: '#8A3B00', bg: '#FFE4B8', border: '#E59A2F' },
  comm: { label: 'Rashi · Tosafot', fg: '#8A3B00', bg: '#FFE4B8', border: '#E59A2F' },
};

function Badge({ label, fg, bg, border }: { label: string; fg: string; bg: string; border?: string }) {
  return (
    <View style={{ backgroundColor: bg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, borderWidth: border ? 1.5 : 0, borderColor: border }}>
      <Text style={{ color: fg, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

/** Étiquettes affichées sous un mot de la liste principale. */
const TAG_TEXT: Record<string, string> = {
  rashi: 'Mostly used by Rashi; rare in the Gemara itself.',
  comm: 'Mostly used by Rashi and Tosafot; rare in the Gemara itself.',
};

/** Étiquettes du mot ; un appui affiche leur signification. */
export function WordTags({ id, lang }: { id: string; lang?: Lang }) {
  const [open, setOpen] = useState<string | null>(null);
  const t = tagFor(id) ?? (lang ? { lang } : null);
  if (!t) return null;
  const tags: [string, { label: string; fg: string; bg: string; border?: string }][] = [[t.lang, LANG_STYLE[t.lang]]];
  if (t.src) tags.push([t.src, SRC_STYLE[t.src]]);
  return (
    <View style={{ alignItems: 'center', marginBottom: 6 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 }}>
        {tags.map(([k, st]) => !(k === 'rashi' || k === 'comm') ? <Badge key={k} {...st} /> : (
          <Pressable key={k} onPress={() => setOpen(open === k ? null : k)} accessibilityRole="button" accessibilityLabel={`${st.label} : ${TAG_TEXT[k]}`}>
            <Badge {...st} />
          </Pressable>
        ))}
      </View>
      {open && <Text style={[s.muted, { fontSize: 13, marginTop: 6, textAlign: 'center' }]}>{TAG_TEXT[open]}</Text>}
    </View>
  );
}

/** Tag legend. */
export function TagLegend() {
  return (
    <View style={{ marginTop: 4 }}>
      <Text style={s.label}>Tag legend</Text>
      <View style={{ gap: 6 }}>
        {(['ar', 'he', 'both'] as Lang[]).map((k) => (
          <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Badge {...LANG_STYLE[k]} />
            <Text style={s.muted}>{k === 'ar' ? 'Aramaic word' : k === 'he' ? 'Hebrew word' : 'same word in Hebrew and Aramaic'}</Text>
          </View>
        ))}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Badge {...SRC_STYLE.comm} />
          <Text style={[s.muted, { flex: 1 }]}>mostly used by Rashi and Tosafot, rare in the Gemara itself</Text>
        </View>
      </View>
    </View>
  );
}

/** Texte HTML simple : <b> en gras (traduction littérale), <mark> surligné (l'expression). */
export function RichHtml({ html, style }: { html: string; style?: object }) {
  const parts: { t: string; b: boolean; m: boolean }[] = [];
  let b = 0;
  let m = 0;
  const re = /<(\/?)(b|strong|mark)\b[^>]*>|<[^>]+>|([^<]+)/gi;
  let x: RegExpExecArray | null;
  while ((x = re.exec(html))) {
    if (x[2]) {
      const d = x[1] ? -1 : 1;
      if (x[2].toLowerCase() === 'mark') m = Math.max(0, m + d);
      else b = Math.max(0, b + d);
    } else if (x[3]) parts.push({ t: decodeEntities(x[3]), b: b > 0, m: m > 0 });
  }
  return (
    <Text style={[s.en, style]}>
      {parts.map((p, i) => (
        <Text key={i} style={[p.m && { backgroundColor: C.hl }, p.b && { fontWeight: '700' }]}>{p.t}</Text>
      ))}
    </Text>
  );
}

const WARN_TEXT: Record<string, string> = {
  ctx: 'The French meaning was translated outside the sentence, so it may differ from the French sentence.',
  literal: 'The English meaning comes from Sefaria’s explanation, not from the literal translation (in bold).',
  lexicon: 'The English meaning comes from the word list (checked word for word in Sefaria), not from Claude’s choice.',
  phrase: 'The translation of the short sentence could not be verified, so only the Aramaic is shown.',
  partial: 'Part of this expression seems to be translated further away in the sentence, so the meaning may be incomplete.',
  wide: 'One bold piece of Sefaria’s English also translates a neighbouring word, so the meaning may include it.',
  two: 'Two meanings are possible here; both are accepted in tests. You can check and correct it below.',
};
const Warn = () => <Text style={{ color: C.mid, fontWeight: '700' }}> ⚠</Text>;
const has = (e: WordEntry, k: string) => !!e.warn?.includes(k as never);

/** Short sentence from Sefaria with the expression highlighted; English (and French if `fr`) keep Sefaria's bold. */
export function Phrase({ e, translations, fr = false, size = 22 }: { e: WordEntry; translations: boolean; fr?: boolean; size?: number }) {
  const p = e.phraseStart != null && e.phraseEnd != null ? { start: e.phraseStart, end: e.phraseEnd } : shortPhrase(e.sentenceHe, e.hlStart, e.hlEnd);
  const text = e.sentenceHe.slice(p.start, p.end);
  return (
    <View>
      <Text style={s.label}>Sentence · {e.ref}</Text>
      <View style={s.phraseBox}>
        <HebrewSentence text={text} start={e.hlStart - p.start} end={e.hlEnd - p.start} size={size} />
        {translations && !!e.phraseEnHtml && <RichHtml html={e.phraseEnHtml} style={{ marginTop: 6 }} />}
        {translations && fr && !!e.phraseFrHtml && <RichHtml html={e.phraseFrHtml} style={[s.fr, { marginTop: 4 }]} />}
        {translations && has(e, 'phrase') && <Text style={[s.muted, { marginTop: 6, fontSize: 13 }]}>Sentence translation unavailable<Warn /></Text>}
      </View>
    </View>
  );
}

/** Full context (the whole Sefaria section) behind a button; English, and French if `fr`. */
export function ContextBox({ e, translations, fr = false }: { e: WordEntry; translations: boolean; fr?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ marginTop: 14 }}>
      <Pressable onPress={() => setOpen(!open)} style={({ pressed }) => [s.ctxBtn, pressed && { opacity: 0.7 }]}>
        <Text style={s.ctxBtnText}>
          {open ? 'Hide context ▴' : translations ? 'Show full context ▾' : 'Show whole section (Aramaic) ▾'}
        </Text>
      </Pressable>
      {open && (
        <View style={s.ctx}>
          <Label>Section · {e.ref}</Label>
          <HebrewSentence text={e.sentenceHe} start={e.hlStart} end={e.hlEnd} size={19} />
          {translations && <EnglishHtml html={e.sentenceEnHtml} style={{ marginTop: 8 }} />}
          {translations && fr && (e.sentenceFrHtml ? <RichHtml html={e.sentenceFrHtml} style={s.fr} /> : <Text style={s.fr}>{e.sentenceFr}</Text>)}
        </View>
      )}
    </View>
  );
}

/** Small FR switch shown at the top right of a card. */
export function FrToggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  // off: a grey pill; on: the colours of the French flag
  return (
    <Pressable onPress={() => onChange(!on)} hitSlop={8} accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel="French translation"
      style={[s.frToggle, on && { borderColor: '#0055A4', backgroundColor: '#FFFFFF', overflow: 'hidden' }]}>
      {on && (
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, flexDirection: 'row' }}>
          <View style={{ flex: 1, backgroundColor: '#0055A4' }} />
          <View style={{ flex: 1, backgroundColor: '#FFFFFF' }} />
          <View style={{ flex: 1, backgroundColor: '#EF4135' }} />
        </View>
      )}
      <Text style={[{ color: '#A3A3A3', fontWeight: '800', fontSize: 13 }, on && { color: '#FFFFFF', textShadowColor: '#00214D', textShadowRadius: 3, textShadowOffset: { width: 0, height: 0 } }]}>FR</Text>
    </Pressable>
  );
}

const LEVEL: Record<number, { label: string; fg: string; bg: string }> = {
  1: { label: 'Essential', fg: '#FFFFFF', bg: '#B42318' },
  2: { label: 'Important', fg: '#7A2E0E', bg: '#FDE2C8' },
  3: { label: 'Useful', fg: '#475467', bg: '#EAECF0' },
};

/** Why a page term was chosen: its importance in the sugya, the sugya's topic, how often it recurs. */
export function TermRank({ e }: { e: WordEntry }) {
  if (e.kind !== 'page' || !e.level) return null;
  const lv = LEVEL[e.level];
  const tractate = e.ref.slice(0, e.ref.lastIndexOf(' '));
  const counts = [
    e.countTractate != null ? `${e.countTractate}× in ${tractate}` : '',
    e.countTalmud != null ? `${e.countTalmud}× in the Talmud` : '',
  ].filter(Boolean).join(' · ');
  return (
    <View style={{ alignItems: 'center', marginBottom: 6, gap: 4 }}>
      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>
        <Badge {...lv} />
        {e.rank != null && <Text style={[s.muted, { fontSize: 12 }]}>#{e.rank} on this daf</Text>}
      </View>
      {!!e.topic && <Text style={[s.muted, { fontSize: 13, textAlign: 'center' }]}>Sugya{e.sugya ? ` ${e.sugya}` : ''}: {e.topic}</Text>}
      {!!counts && <Text style={[s.muted, { fontSize: 12 }]}>{counts}</Text>}
    </View>
  );
}

/**
 * Learn card: the expression, its English meaning (French optional), a short sentence; the whole section behind a
 * button. An expert review (authoritative for every user) replaces or confirms the meaning; the editor can review
 * the card here.
 */
export function WordCard({ e, showWord = true, frDefault = false, review, editor, onReviewed }: {
  e: WordEntry; showWord?: boolean; frDefault?: boolean; review?: ReviewEntry; editor?: string | null; onReviewed?: (r: Reviews) => void;
}) {
  const [fr, setFr] = useState(frDefault);
  const [noteOpen, setNoteOpen] = useState(false);
  const shown = applyReview(e, review);
  const warns = (shown.warn ?? []).filter((k) => (fr || k !== 'ctx') && k !== 'two');
  return (
    <Card>
      <View style={{ alignItems: 'flex-end', marginBottom: -24, zIndex: 1 }}>
        <FrToggle on={fr} onChange={setFr} />
      </View>
      {showWord && <Text style={[s.word, { paddingHorizontal: 44 }]}>{e.he}</Text>}
      {!!e.note && (
        <Pressable onPress={() => setNoteOpen(!noteOpen)} accessibilityRole="button" accessibilityLabel="Note about this word" style={{ alignSelf: 'center', marginTop: -4, marginBottom: 6 }}>
          <Text style={s.info}>ⓘ{noteOpen ? '' : ' Note'}</Text>
        </Pressable>
      )}
      {!!e.note && noteOpen && <Text style={[s.infoText, { textAlign: 'center', marginTop: 0 }]}>{e.note}</Text>}
      <WordTags id={e.id} lang={e.lang} />
      <TermRank e={e} />
      <Label>{shown.reviewed ? 'Meaning (expert-reviewed)' : e.id.startsWith('lx:') ? 'Meaning (Lexique, not yet verified)' : 'Meaning (Sefaria)'}</Label>
      <Text style={s.meaningMain}>{shown.meaningEn}{(has(shown, 'literal') || has(shown, 'lexicon') || has(shown, 'partial') || has(shown, 'wide')) && <Warn />}</Text>
      {!!shown.reviewed && <Text style={s.noteReviewed}>✓ Expert-reviewed{shown.sefariaEn ? ` · Sefaria’s wording: “${shown.sefariaEn}”` : ''}</Text>}
      {!!review?.note && stillValid(e, review) && <Text style={[s.muted, { fontSize: 14, marginTop: 2 }]}>Note: {review.note}</Text>}
      {!shown.reviewed && e.jastrow && <Text style={s.noteGood}>✓ Confirmed by Jastrow’s dictionary</Text>}
      {has(shown, 'two') && !!shown.altEn && (
        <Text style={s.noteWarn}>⚠ 2 possible meanings here: “{shown.meaningEn}” or “{shown.altEn}”{fr && shown.altFr ? ` (${shown.altFr})` : ''}</Text>
      )}
      {!!shown.alsoEn && shown.alsoEn !== shown.meaningEn && (
        <Text style={[s.muted, { fontSize: 14, marginTop: 4 }]}>
          Also often: “{shown.alsoEn}”{shown.alsoN ? ` (${shown.alsoN[0]} of ${shown.alsoN[1]} other places checked)` : ''}{fr && shown.alsoFr ? ` · ${shown.alsoFr}` : ''}
        </Text>
      )}
      {fr && !!shown.meaningFr && (
        <>
          <Label>French</Label>
          <Text style={s.meaningFr2}>{shown.meaningFr}{has(shown, 'ctx') && <Warn />}</Text>
        </>
      )}
      <Phrase e={e} translations fr={fr} />
      <ContextBox key={e.id} e={e} translations fr={fr} />
      {!!warns.length && (
        <View style={s.warnBox}>
          {warns.map((k) => (
            <Text key={k} style={s.warnText}>⚠ {WARN_TEXT[k]}</Text>
          ))}
        </View>
      )}
      {!!editor && <ReviewBox key={reviewKey(e)} e={e} review={review} token={editor} onSaved={onReviewed} />}
      <SourceNote source={e.source} />
    </Card>
  );
}

const VERDICT_TEXT: Record<Verdict, string> = { right: '✓ Right', close: '≈ Close', wrong: '✗ Wrong' };

/** Kinds of mistakes, to group the editor's findings and improve the method. */
export const CAUSES = [
  'Includes a neighbouring word',
  'Incomplete (words missing)',
  'Includes a name',
  'Includes Steinsaltz’s explanation',
  'Wrong sense in this context',
  'Too literal',
  'Too free / paraphrased',
  'Wrong part highlighted',
  'Other',
];

/**
 * The editor's review of a card: Right (confirmed), Close (optionally a better wording; the app's is still accepted)
 * or Wrong (the expert meaning replaces the app's). Saved in the repository for every user.
 */
export function ReviewBox({ e, review, token, onSaved, onDone }: {
  e: WordEntry; review?: ReviewEntry; token: string; onSaved?: (r: Reviews) => void; onDone?: () => void;
}) {
  const [mode, setMode] = useState<Verdict | null>(null);
  const [text, setText] = useState(review?.meaning ?? '');
  const [note, setNote] = useState(review?.note ?? '');
  const [causes, setCauses] = useState<string[]>(review?.causes ?? []);
  const [why, setWhy] = useState(review?.why ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const changed = !!review && !stillValid(e, review);
  const save = async (verdict: Verdict | null) => {
    setBusy(true);
    setErr('');
    try {
      const meaning = text.trim();
      const entry: ReviewEntry | null = verdict
        ? {
            verdict,
            ...(verdict !== 'right' && meaning && meaning !== e.meaningEn ? { meaning } : {}),
            ...(note.trim() ? { note: note.trim() } : {}),
            ...(verdict !== 'right' && causes.length ? { causes } : {}),
            ...(verdict !== 'right' && why.trim() ? { why: why.trim() } : {}),
            checked: e.meaningEn,
            he: e.he,
            ref: e.ref,
            date: new Date().toISOString().slice(0, 10),
          }
        : null;
      onSaved?.(await saveReview(token, reviewKey(e), entry));
      setMode(null);
      onDone?.();
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const choices = [...new Set([e.altEn, e.alsoEn, review?.meaning].filter((x): x is string => !!x && x !== e.meaningEn))];
  return (
    <View style={[s.phraseBox, { marginTop: 12, borderColor: C.good }]}>
      <Text style={[s.body, { fontWeight: '700' }]}>Expert review · {e.ref}</Text>
      {review && !changed && (
        <Text style={s.muted}>
          Your verdict: {VERDICT_TEXT[review.verdict]}{review.meaning ? ` → “${review.meaning}”` : ''} · {review.date}
        </Text>
      )}
      {review && !changed && (!!review.causes?.length || !!review.why) && (
        <Text style={[s.muted, { fontSize: 13, marginTop: 2 }]}>Why: {[...(review.causes ?? []), review.why].filter(Boolean).join(' · ')}</Text>
      )}
      {changed && <Text style={s.noteWarn}>⟳ The app’s meaning changed since your review (it was “{review!.checked}”): review it again.</Text>}
      <View style={[s.row, { gap: 6, marginTop: 8 }]}>
        <Button title={VERDICT_TEXT.right} disabled={busy} kind={review?.verdict === 'right' && !changed ? 'primary' : 'secondary'} onPress={() => save('right')} style={{ flex: 1, paddingHorizontal: 4 }} />
        <Button title={VERDICT_TEXT.close} disabled={busy} kind={mode === 'close' || (review?.verdict === 'close' && !changed && !mode) ? 'primary' : 'secondary'} onPress={() => setMode('close')} style={{ flex: 1, paddingHorizontal: 4 }} />
        <Button title={VERDICT_TEXT.wrong} disabled={busy} kind={mode === 'wrong' || (review?.verdict === 'wrong' && !changed && !mode) ? 'primary' : 'secondary'} onPress={() => setMode('wrong')} style={{ flex: 1, paddingHorizontal: 4 }} />
      </View>
      {!!mode && (
        <View style={{ marginTop: 8 }}>
          <Text style={s.muted}>
            {mode === 'wrong' ? 'The right meaning of this expression here (it replaces the app’s for everyone):' : 'A better wording, if any (the app’s stays accepted in tests):'}
          </Text>
          {!!choices.length && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
              {choices.map((c) => (
                <Pressable key={c} onPress={() => setText(c)} style={[s.chip, text === c && { backgroundColor: C.accent }]}>
                  <Text style={{ color: text === c ? '#fff' : C.accent, fontWeight: '600' }}>{c}</Text>
                </Pressable>
              ))}
            </View>
          )}
          <TextInput style={s.input} value={text} onChangeText={setText} placeholder="Meaning in English" autoCorrect={false} />
          <TextInput style={s.input} value={note} onChangeText={setNote} placeholder="Note (optional, shown on the card)" />
          <Text style={[s.label, { marginTop: 8 }]}>Why was it mistranslated? (for improving the app; not shown to users)</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {CAUSES.map((c) => {
              const on = causes.includes(c);
              return (
                <Pressable key={c} onPress={() => setCauses(on ? causes.filter((x) => x !== c) : [...causes, c])} style={[s.chip, { paddingVertical: 4 }, on && { backgroundColor: C.accent }]}>
                  <Text style={{ color: on ? '#fff' : C.accent, fontSize: 13, fontWeight: '600' }}>{c}</Text>
                </Pressable>
              );
            })}
          </View>
          <TextInput
            style={[s.input, { minHeight: 70, textAlignVertical: 'top' }]}
            value={why}
            onChangeText={setWhy}
            multiline
            placeholder="How or why it went wrong (your notes)"
          />
          <View style={[s.row, { gap: 8 }]}>
            <Button title={busy ? 'Saving…' : 'Save'} disabled={busy || (mode === 'wrong' && !text.trim())} onPress={() => save(mode)} style={{ flex: 1 }} />
            <Button title="Cancel" kind="secondary" disabled={busy} onPress={() => setMode(null)} style={{ flex: 1 }} />
          </View>
        </View>
      )}
      {!!review && !mode && <Button title="Remove my review" kind="ghost" disabled={busy} onPress={() => save(null)} />}
      {!!err && <Text style={{ color: C.bad, marginTop: 6 }}>{err}</Text>}
    </View>
  );
}

/** A line (label, value) with an ⓘ: a tap shows a one-line explanation under it (phones have no hover). */
export function Tip({ label, value, info, style }: { label: React.ReactNode; value?: React.ReactNode; info: string; style?: object }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={[{ marginVertical: 3 }, style]}>
      <Pressable onPress={() => setOpen(!open)} style={[s.row, { gap: 6 }]} accessibilityRole="button" accessibilityHint={info}>
        <Text style={[s.body, { flexShrink: 1 }]}>{label}</Text>
        <Text style={s.info}>ⓘ</Text>
        {value != null && <Text style={[s.body, { marginLeft: 'auto', fontWeight: '700' }]}>{value}</Text>}
      </Pressable>
      {open && <Text style={s.infoText}>{info}</Text>}
    </View>
  );
}

const STAGE_INFO: Record<string, (t: { mcq: number; typed: number }) => string> = {
  new: () => 'A new word: it is shown in the lesson, then asked as multiple choice.',
  mcq: (t) => `Asked as multiple choice until ${t.mcq} correct answers on different days, then as a typed answer. A wrong answer starts the count again.`,
  typed: (t) => `Asked as a typed answer. Mastered after ${t.typed} correct answers on different days. A wrong answer starts the count again; two in a row send it back to multiple choice.`,
  mastered: () => 'Mastered. It comes back now and then as a check-up (after 7, 14, then 30 days); a wrong answer sends it back to typed answers.',
};

/** Where a word is in its journey, e.g. "Multiple choice · 2 of 3", with its explanation. */
export function StageLine({ p, t, checkup, after, small }: { p?: WordProgress; t: { mcq: number; typed: number }; checkup?: boolean; after?: boolean; small?: boolean }) {
  const [open, setOpen] = useState(false);
  const stage = stageOf(p);
  const text = checkup ? 'Check-up of a mastered word' : `${after ? 'Now: ' : ''}${stageText(p, t)}`;
  const color = stage === 'mastered' ? C.good : stage === 'typed' ? C.accent : stage === 'mcq' ? C.mid : C.muted;
  return (
    <View style={{ alignItems: small ? 'flex-start' : 'center', marginBottom: 4 }}>
      <Pressable onPress={() => setOpen(!open)} style={[s.row, { gap: 6 }]}>
        <Text style={{ color, fontWeight: '700', fontSize: small ? 13 : 14 }}>{text}</Text>
        <Text style={s.info}>ⓘ</Text>
      </Pressable>
      {open && <Text style={[s.infoText, { textAlign: small ? 'left' : 'center' }]}>{STAGE_INFO[stage](t)}</Text>}
    </View>
  );
}

export function Label({ children }: { children: React.ReactNode }) {
  return <Text style={s.label}>{children}</Text>;
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  pad: { padding: 16, paddingBottom: 48 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  h1: { fontSize: 26, fontWeight: '700', color: C.ink, marginBottom: 4 },
  h2: { fontSize: 19, fontWeight: '700', color: C.ink, marginTop: 8, marginBottom: 8 },
  muted: { color: C.muted, fontSize: 15 },
  body: { color: C.ink, fontSize: 16, lineHeight: 23 },
  card: { backgroundColor: C.card, borderRadius: 14, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: C.border },
  btn: { backgroundColor: C.accent, paddingVertical: 14, paddingHorizontal: 18, borderRadius: 12, alignItems: 'center', marginVertical: 6 },
  btnSecondary: { backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: C.accent, paddingVertical: 12.5, paddingHorizontal: 8 },
  btnGhost: { backgroundColor: 'transparent' },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '600', textAlign: 'center' },
  he: { writingDirection: 'rtl', textAlign: 'right', color: C.ink },
  hl: { backgroundColor: C.hl, fontWeight: '700' },
  en: { color: C.ink, fontSize: 15, lineHeight: 22 },
  fr: { color: C.accent, fontSize: 15, lineHeight: 22, marginTop: 8, fontStyle: 'italic' },
  word: { fontSize: 34, textAlign: 'center', color: C.ink, marginBottom: 8, writingDirection: 'rtl' },
  label: { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, color: C.muted, marginTop: 12, marginBottom: 4 },
  meaningFr: { fontSize: 20, fontWeight: '700', color: C.accent },
  meaningEn: { fontSize: 16, color: C.ink },
  meaningMain: { fontSize: 21, fontWeight: '700', color: C.ink },
  meaningFr2: { fontSize: 17, color: C.accent, fontStyle: 'italic' },
  frToggle: { borderWidth: 1.5, borderColor: '#E5E5E5', backgroundColor: '#F0F0F0', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  source: { fontSize: 11, color: C.muted, marginTop: 12, lineHeight: 15 },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 10, padding: 12, fontSize: 17, color: C.ink, marginVertical: 6 },
  row: { flexDirection: 'row', alignItems: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 6 },
  ctxBtn: { borderWidth: 1, borderColor: C.accent, borderRadius: 10, paddingVertical: 10, alignItems: 'center' },
  ctxBtnText: { color: C.accent, fontSize: 15, fontWeight: '600' },
  ctx: { marginTop: 8, paddingTop: 4, borderTopWidth: 1, borderTopColor: C.border },
  warnBox: { marginTop: 12, backgroundColor: '#FFF6E5', borderRadius: 8, padding: 10, gap: 4 },
  warnText: { color: '#8A5300', fontSize: 13, lineHeight: 18 },
  info: { color: C.accent, fontSize: 15, fontWeight: '700' },
  link: { color: C.accent, fontSize: 15, fontWeight: '600' },
  infoText: { color: C.muted, fontSize: 13, lineHeight: 18, marginTop: 4, marginBottom: 2 },
  phraseBox: { backgroundColor: '#FBF8F1', borderRadius: 10, padding: 12, borderWidth: 1, borderColor: C.border },
  noteGood: { color: C.good, fontSize: 14, fontWeight: '600', marginTop: 4 },
  noteReviewed: { color: '#fff', backgroundColor: C.good, alignSelf: 'flex-start', borderRadius: 6, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 3, fontSize: 13, fontWeight: '700', marginTop: 6 },
  noteWarn: { color: '#8A5300', fontSize: 14, fontWeight: '600', marginTop: 4 },
  chip: { borderWidth: 1, borderColor: C.accent, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
});
