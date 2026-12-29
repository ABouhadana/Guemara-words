import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, ViewStyle } from 'react-native';
import type { WordEntry } from '../lib/words';
import type { Source } from '../lib/sefaria';
import { tagFor, Lang, Src } from '../data/word-tags';
import { shortPhrase } from '../lib/shared';
import { lexInfo, type LexContext } from '../lib/lexicon';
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

export function SourceNote({ source, refText, frChecked }: { source: Source; refText?: string; frChecked?: boolean }) {
  return (
    <Text style={s.source}>
      {refText ? `${refText} · ` : ''}Source: Sefaria.org — {source.heVersion}; English translation: {source.enVersion} ({source.enLicense}, personal non-commercial use). French: {frChecked ? 'translated in the sentence and checked' : 'machine translation'}.
    </Text>
  );
}

// ---------- étiquettes (langue, origine) ----------
const LANG_STYLE: Record<Lang, { label: string; fg: string; bg: string }> = {
  ar: { label: 'Aramaic', fg: '#1B2A4E', bg: '#E6E9F1' },
  he: { label: 'Hebrew', fg: '#7A5A1E', bg: '#F3ECDD' },
  both: { label: 'Hebrew and Aramaic', fg: '#5B3A7E', bg: '#EEE7F4' },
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
export function Phrase({ e, translations, fr = false, size = 22, right }: { e: WordEntry; translations: boolean; fr?: boolean; size?: number; right?: React.ReactNode }) {
  const p = e.phraseStart != null && e.phraseEnd != null ? { start: e.phraseStart, end: e.phraseEnd } : shortPhrase(e.sentenceHe, e.hlStart, e.hlEnd);
  const text = e.sentenceHe.slice(p.start, p.end);
  return (
    <View>
      {right ? (
        <View style={[s.row, { justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 8 }]}>
          <Text style={[s.label, { flexShrink: 1 }]}>{e.ref}</Text>
          {right}
        </View>
      ) : <Text style={s.label}>{e.ref}</Text>}
      <View style={s.phraseBox}>
        <HebrewSentence text={text} start={e.hlStart - p.start} end={e.hlEnd - p.start} size={size} />
        {translations && !!e.phraseEnHtml && <RichHtml html={e.phraseEnHtml} style={{ marginTop: 6 }} />}
        {translations && !e.phraseEnHtml && !has(e, 'phrase') && !!e.sentenceEnHtml && <EnglishHtml html={e.sentenceEnHtml} style={{ marginTop: 6 }} />}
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

/** ⓘ next to a meaning: a tap shows the reviewer's note on that meaning (phones have no hover). */
export function InfoDot({ open, onPress }: { open: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel={open ? 'Hide the note' : 'Note on this meaning'}
      style={({ pressed }) => ({ minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: open ? C.accent : '#fff', borderWidth: 1, borderColor: C.accent, opacity: pressed ? 0.7 : 1 })}>
      <Text style={{ color: open ? '#fff' : C.accent, fontSize: 15, fontWeight: '700' }}>ⓘ</Text>
    </Pressable>
  );
}

/** First letter in capitals on screen (the stored meaning, used to grade typed answers, is unchanged). */
export const cap = (x: string) => (x ? x.charAt(0).toUpperCase() + x.slice(1) : x);

/** Language pill of the card's top row: same height as the FR switch. */
export function LangPill({ lang, edit }: { lang: Lang; edit?: boolean }) {
  const st = LANG_STYLE[lang];
  return (
    <View style={{ height: 28, justifyContent: 'center', backgroundColor: st.bg, borderRadius: 999, paddingHorizontal: 12 }}>
      <Text style={{ color: st.fg, fontSize: 13, fontWeight: '700' }}>{st.label}{edit ? '  ✎' : ''}</Text>
    </View>
  );
}

/** Small outlined button under the meaning (Dictionary, More). */
function CardBtn({ title, count, onPress }: { title: string; count?: number; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.accent, borderRadius: 8, paddingHorizontal: 10, backgroundColor: '#fff', opacity: pressed ? 0.7 : 1 })}>
      <Text style={{ color: C.accent, fontSize: 14, fontWeight: '600' }}>{title}</Text>
      {count != null && <Text style={{ color: C.accent, fontSize: 12, fontWeight: '700', backgroundColor: C.accentSoft, borderRadius: 9, overflow: 'hidden', paddingHorizontal: 7, paddingVertical: 1 }}>{count}</Text>}
      <Text style={{ color: C.accent, fontSize: 14, fontWeight: '600' }}>›</Text>
    </Pressable>
  );
}

/** Other places of the Core word in the Bavli (prepared Lexique contexts), besides the card's own sentence. */
function useOtherPlaces(e: WordEntry): LexContext[] {
  const [list, setList] = useState<LexContext[]>([]);
  useEffect(() => {
    let live = true;
    setList([]);
    if (e.coreN == null) return;
    lexInfo()
      .then((info) => { if (live) setList((info[e.coreN!]?.contexts ?? []).filter((c) => c.ref !== e.ref && !!c.he).slice(0, 3)); })
      .catch(() => {});
    return () => { live = false; };
  }, [e.id, e.coreN, e.ref]);
  return list;
}

/** One line of the More sheet. */
type MoreRow = { label: string; he?: string; text: string };
function moreRows(e: WordEntry, src?: Src): MoreRow[] {
  const rows: MoreRow[] = [];
  if (src) rows.push({ label: 'Used mostly in', text: src === 'rashi' ? 'Rashi (rare in the Gemara itself)' : 'Rashi and Tosafot (rare in the Gemara itself)' });
  for (const r of e.more ?? []) rows.push(r);
  return rows;
}

/**
 * Learn card (design agreed 16 Dec 2026): language pill and FR on the top row; the word, with one quiet line under it
 * only for an abbreviation or another spelling; the meaning in a soft green box (first letter in capitals); Dictionary
 * and More under it (More opens a sheet, shown only when it has something); the sentence with "+N places" for more
 * quotes; then the full context, other meanings kept by the editor, warnings and the source. An ⓘ next to a meaning
 * shows the reviewer's note on it. Daf terms say whether they were reviewed. In editor mode a ✎ Edit pill opens the edit card.
 */
export function WordCard({ e, showWord = true, frDefault = false, onEdit, dictionary }: {
  e: WordEntry; showWord?: boolean; frDefault?: boolean; onEdit?: () => void; dictionary?: () => void;
}) {
  const [fr, setFr] = useState(frDefault);
  const [noteOpen, setNoteOpen] = useState(false);
  const [altNote, setAltNote] = useState<number | null>(null);
  const [altOpen, setAltOpen] = useState<number | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [placesOpen, setPlacesOpen] = useState(false);
  const places = useOtherPlaces(e);
  const reviewed = e.mark === 'reviewed' || !!e.reviewed;
  const warns = reviewed ? [] : (e.warn ?? []).filter((k) => (fr || k !== 'ctx') && k !== 'two');
  const tag = tagFor(e.id) ?? (e.lang ? { lang: e.lang } : null);
  const more = moreRows(e, tag?.src);
  const quiet = [e.abbr ? `abbr. ${e.abbr}` : '', e.alsoWritten ? `also written ${e.alsoWritten}` : ''].filter(Boolean).join(' · ');
  return (
    <Card>
      <View style={[s.row, { justifyContent: 'space-between', alignItems: 'center', gap: 6 }]}>
        <View style={[s.row, { gap: 6, alignItems: 'center', flexShrink: 1 }]}>
          {onEdit && <EditPill onPress={onEdit} />}
          {tag && <LangPill lang={tag.lang} />}
        </View>
        <FrToggle on={fr} onChange={setFr} />
      </View>
      {showWord && (
        <View pointerEvents="box-none" style={{ minHeight: 84, marginTop: -14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}>
          <Text style={[s.word, { marginBottom: 0, lineHeight: 42 }]}>{e.he}</Text>
          {!!quiet && <Text style={[s.muted, { fontSize: 13, textAlign: 'center', marginTop: 2 }]}>{quiet}</Text>}
        </View>
      )}
      <TermRank e={e} />
      <View style={{ marginTop: showWord ? 6 : 12, minHeight: 84, backgroundColor: C.goodPale, borderWidth: 1, borderColor: C.goodLine, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14, justifyContent: 'center' }}>
        <View style={[s.row, { gap: 8, alignItems: 'center' }]}>
          <Text style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, color: C.goodInk, marginBottom: 4 }}>Meaning</Text>
          {e.kind === 'page' && <ReviewMark reviewed={reviewed} />}
        </View>
        <View style={[s.row, { alignItems: 'flex-start', gap: 8 }]}>
          <Text style={{ fontSize: 22, fontWeight: '700', color: C.ink, flexShrink: 1 }}>{cap(e.meaningEn)}{!reviewed && (has(e, 'literal') || has(e, 'lexicon') || has(e, 'partial') || has(e, 'wide')) && <Warn />}</Text>
          {!!e.mainNote && <InfoDot open={noteOpen} onPress={() => setNoteOpen(!noteOpen)} />}
        </View>
        {!!e.mainNote && noteOpen && <Text style={s.infoText}>{fr && e.mainNoteFr ? e.mainNoteFr : e.mainNote}</Text>}
        {!reviewed && e.jastrow && <Text style={s.noteGood}>✓ Confirmed by Jastrow’s dictionary</Text>}
        {!reviewed && has(e, 'two') && !!e.altEn && (
          <Text style={s.noteWarn}>⚠ 2 possible meanings here: “{e.meaningEn}” or “{e.altEn}”{fr && e.altFr ? ` (${e.altFr})` : ''}</Text>
        )}
        {!reviewed && !!e.alsoEn && e.alsoEn !== e.meaningEn && (
          <Text style={[s.muted, { fontSize: 14, marginTop: 4 }]}>
            Also often: “{e.alsoEn}”{e.alsoN ? ` (${e.alsoN[0]} of ${e.alsoN[1]} other places checked)` : ''}{fr && e.alsoFr ? ` · ${e.alsoFr}` : ''}
          </Text>
        )}
        {fr && !!e.meaningFr && (
          <>
            <Text style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, color: C.goodInk, marginTop: 8, marginBottom: 2 }}>French</Text>
            <Text style={s.meaningFr2}>{cap(e.meaningFr)}{has(e, 'ctx') && <Warn />}</Text>
          </>
        )}
      </View>
      {(!!dictionary || more.length > 0) && (
        <View style={[s.row, { gap: 8, marginTop: 16, flexWrap: 'wrap' }]}>
          {!!dictionary && <CardBtn title="📖 Dictionary" onPress={dictionary} />}
          {more.length > 0 && <CardBtn title="More" count={more.length} onPress={() => setMoreOpen(true)} />}
        </View>
      )}
      <View style={{ marginTop: 8 }}>
        <Phrase e={e} translations fr={fr} right={places.length > 0 ? (
          <Pressable onPress={() => setPlacesOpen(!placesOpen)} accessibilityRole="button" accessibilityLabel={placesOpen ? 'Hide the other places' : `${places.length} more places`}
            style={({ pressed }) => ({ minHeight: 30, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: C.accentLine, backgroundColor: C.accentPale, opacity: pressed ? 0.7 : 1 })}>
            <Text style={{ color: C.accent, fontSize: 12, fontWeight: '700' }}>{placesOpen ? 'Hide places ▴' : `+${places.length} place${places.length > 1 ? 's' : ''} ›`}</Text>
          </Pressable>
        ) : undefined} />
      </View>
      {placesOpen && places.map((c) => (
        <View key={c.ref} style={{ marginTop: 6 }}><AltSentence a={{ ref: c.ref, he: c.he, hlStart: c.hlStart, hlEnd: c.hlEnd, enHtml: c.enHtml }} translations /></View>
      ))}
      <ContextBox key={e.id} e={e} translations fr={fr} />
      {!!e.alts?.length && (
        <View style={{ marginTop: 14, gap: 8 }}>
          <Label>{e.alts.length > 1 ? 'Other meanings' : 'Another meaning'}</Label>
          {e.alts.map((a, i) => (
            <View key={a.text} style={{ backgroundColor: C.sandPale, borderWidth: 1, borderColor: C.sandLine, borderRadius: 12, padding: 10, gap: 4 }}>
              <View style={[s.row, { alignItems: 'flex-start', gap: 8 }]}>
                <Text style={{ fontSize: 17, fontWeight: '700', color: C.ink, flexShrink: 1 }}>{cap(a.text)}{fr && a.fr ? <Text style={{ fontWeight: '400', color: C.accent, fontStyle: 'italic' }}>{`  ${a.fr}`}</Text> : null}</Text>
                {!!a.note && <InfoDot open={altNote === i} onPress={() => setAltNote(altNote === i ? null : i)} />}
              </View>
              {!!a.note && altNote === i && <Text style={s.infoText}>{fr && a.noteFr ? a.noteFr : a.note}</Text>}
              <Pressable onPress={() => setAltOpen(altOpen === i ? null : i)} style={{ alignSelf: 'flex-start', minHeight: 30, justifyContent: 'center' }}>
                <Text style={{ color: C.accent, fontSize: 14, fontWeight: '600' }}>{altOpen === i ? 'Hide the sentence ▴' : `See the sentence · ${a.ref} ›`}</Text>
              </Pressable>
              {altOpen === i && <AltSentence a={a} translations />}
            </View>
          ))}
        </View>
      )}
      {!!warns.length && (
        <View style={s.warnBox}>
          {warns.map((k) => (
            <Text key={k} style={s.warnText}>⚠ {WARN_TEXT[k]}</Text>
          ))}
        </View>
      )}
      <SourceNote source={e.source} frChecked={e.id.startsWith('lx:')} />
      {moreOpen && (
        <Modal visible transparent animationType="slide" onRequestClose={() => setMoreOpen(false)}>
          <Pressable onPress={() => setMoreOpen(false)} style={{ flex: 1, backgroundColor: 'rgba(31,36,48,0.45)', justifyContent: 'flex-end' }}>
            <Pressable onPress={() => {}} style={{ backgroundColor: '#fff', borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 24, maxHeight: '80%' }}>
              <View style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#D6CFBF', marginBottom: 8 }} />
              <View style={[s.row, { justifyContent: 'space-between', alignItems: 'center', gap: 8 }]}>
                <Text style={{ fontSize: 17, fontWeight: '700', color: C.accent, flexShrink: 1 }}>More on <Text style={{ fontSize: 21 }}>{e.he}</Text></Text>
                <Pressable onPress={() => setMoreOpen(false)} accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 22, color: C.muted }}>✕</Text></Pressable>
              </View>
              <ScrollView>
                {more.map((r, i) => (
                  <View key={i} style={[s.row, { gap: 10, alignItems: 'center', paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#EFE9DC' }]}>
                    <Text style={{ width: 100, fontSize: 12, fontWeight: '600', color: C.muted }}>{r.label}</Text>
                    {!!r.he && <Text style={{ fontSize: 21, fontWeight: '700', color: C.ink, writingDirection: 'rtl' }}>{r.he}</Text>}
                    <Text style={{ flex: 1, fontSize: 14, color: C.inkSoft }}>{r.text}</Text>
                  </View>
                ))}
              </ScrollView>
            </Pressable>
          </Pressable>
        </Modal>
      )}
    </Card>
  );
}

/** Daf terms: ✓ Reviewed / Not yet reviewed (learners). */
export function ReviewMark({ reviewed }: { reviewed: boolean }) {
  return (
    <Text style={{ fontSize: 11, fontWeight: '700', marginTop: 10, color: reviewed ? C.goodInk : C.muted, backgroundColor: reviewed ? C.goodSoft : '#F1EDE4', borderRadius: 6, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1 }}>
      {reviewed ? '✓ Reviewed' : 'Not yet reviewed'}
    </Text>
  );
}

/** ✎ Edit (editor mode only): opens the edit card. */
export function EditPill({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel="Edit this card" style={({ pressed }) => ({ minHeight: 30, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: C.accent, backgroundColor: '#fff', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
      <Text style={{ color: C.accent, fontSize: 13, fontWeight: '700' }}>✎ Edit</Text>
    </Pressable>
  );
}

/** The sentence of another meaning (translated on Learn cards, Aramaic only on Test cards). */
export function AltSentence({ a, translations }: { a: { ref: string; he: string; hlStart: number; hlEnd: number; enHtml: string }; translations: boolean }) {
  const p = shortPhrase(a.he, a.hlStart, a.hlEnd);
  return (
    <View>
      <Text style={s.label}>{a.ref}</Text>
      <View style={s.phraseBox}>
        <HebrewSentence text={a.he.slice(p.start, p.end)} start={a.hlStart - p.start} end={a.hlEnd - p.start} size={20} />
        {translations && !!a.enHtml && <EnglishHtml html={a.enHtml} style={{ marginTop: 6 }} />}
      </View>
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
  meaningNote: { fontSize: 14, color: '#6B6F7B', fontStyle: 'italic', marginTop: 2 },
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
  frToggle: { borderWidth: 1.5, borderColor: '#E5E5E5', backgroundColor: '#F0F0F0', borderRadius: 999, paddingHorizontal: 12, height: 28, justifyContent: 'center' },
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
