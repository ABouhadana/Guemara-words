import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import type { WordEntry } from '../lib/words';
import type { Source } from '../lib/sefaria';
import { tagFor, Lang, Src } from '../data/word-tags';

export const C = {
  bg: '#F7F3EA',
  card: '#FFFFFF',
  ink: '#1F2430',
  muted: '#6B6F7B',
  accent: '#1E4E8C',
  accentSoft: '#E3ECF8',
  gold: '#B7791F',
  good: '#2F855A',
  mid: '#C77D12',
  bad: '#C53030',
  hl: '#FCE7A8',
  border: '#E4DED0',
};

export function Button({ title, onPress, kind = 'primary', disabled, style }: {
  title: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'ghost'; disabled?: boolean; style?: ViewStyle;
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
      <Text style={[s.btnText, kind !== 'primary' && { color: C.accent }]}>{title}</Text>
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

/** Anglais de Sefaria : le gras (traduction littérale) est rendu en gras. */
export function EnglishHtml({ html, style }: { html: string; style?: object }) {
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
      {refText ? `${refText} · ` : ''}Source : Sefaria.org — {source.heVersion} ; traduction anglaise : {source.enVersion} ({source.enLicense}, usage personnel non commercial). Français : traduction automatique.
    </Text>
  );
}

// ---------- étiquettes (langue, origine) ----------
const LANG_STYLE: Record<Lang, { label: string; fg: string; bg: string }> = {
  ar: { label: 'Araméen', fg: '#0F5E57', bg: '#D5F2EC' },
  he: { label: 'Hébreu', fg: '#33317F', bg: '#E2E4FB' },
  both: { label: 'Hébreu et araméen', fg: '#6A2A8C', bg: '#F1E4F8' },
};
const SRC_STYLE: Record<Src, { label: string; fg: string; bg: string; border: string }> = {
  rashi: { label: 'Rachi', fg: '#8A3B00', bg: '#FFE4B8', border: '#E59A2F' },
  comm: { label: 'Rachi · Tossafot', fg: '#8A3B00', bg: '#FFE4B8', border: '#E59A2F' },
};

function Badge({ label, fg, bg, border }: { label: string; fg: string; bg: string; border?: string }) {
  return (
    <View style={{ backgroundColor: bg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, borderWidth: border ? 1.5 : 0, borderColor: border }}>
      <Text style={{ color: fg, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

/** Étiquettes affichées sous un mot de la liste principale. */
export function WordTags({ id }: { id: string }) {
  const t = tagFor(id);
  if (!t) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginBottom: 6 }}>
      <Badge {...LANG_STYLE[t.lang]} />
      {t.src && <Badge {...SRC_STYLE[t.src]} />}
    </View>
  );
}

/** Légende des étiquettes. */
export function TagLegend() {
  return (
    <View style={{ marginTop: 4 }}>
      <Text style={s.label}>Légende des étiquettes</Text>
      <View style={{ gap: 6 }}>
        {(['ar', 'he', 'both'] as Lang[]).map((k) => (
          <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Badge {...LANG_STYLE[k]} />
            <Text style={s.muted}>{k === 'ar' ? 'mot araméen' : k === 'he' ? 'mot hébreu' : 'même mot en hébreu et en araméen'}</Text>
          </View>
        ))}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Badge {...SRC_STYLE.comm} />
          <Text style={[s.muted, { flex: 1 }]}>mot surtout employé par Rachi et Tossafot, rare dans la Guémara</Text>
        </View>
      </View>
    </View>
  );
}

/**
 * Contexte complet replié derrière un bouton : la phrase de Sefaria (mot surligné),
 * et, si `translations`, l'anglais de Sefaria et sa traduction française.
 */
export function ContextBox({ e, translations }: { e: WordEntry; translations: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ marginTop: 14 }}>
      <Pressable onPress={() => setOpen(!open)} style={({ pressed }) => [s.ctxBtn, pressed && { opacity: 0.7 }]}>
        <Text style={s.ctxBtnText}>
          {open ? 'Masquer le contexte ▴' : translations ? 'Voir le contexte complet ▾' : 'Voir la phrase en araméen ▾'}
        </Text>
      </Pressable>
      {open && (
        <View style={s.ctx}>
          <Label>Phrase · {e.ref}</Label>
          <HebrewSentence text={e.sentenceHe} start={e.hlStart} end={e.hlEnd} size={20} />
          {translations && (
            <>
              <EnglishHtml html={e.sentenceEnHtml} style={{ marginTop: 8 }} />
              <Text style={s.fr}>{e.sentenceFr}</Text>
            </>
          )}
        </View>
      )}
    </View>
  );
}

/** Fiche d'un mot : l'expression et sa traduction seulement ; le contexte complet est derrière un bouton. */
export function WordCard({ e, showWord = true }: { e: WordEntry; showWord?: boolean }) {
  return (
    <Card>
      {showWord && <Text style={s.word}>{e.he}</Text>}
      <WordTags id={e.id} />
      <Label>Sens (français)</Label>
      <Text style={s.meaningFr}>{e.meaningFr}</Text>
      <Label>Sens (anglais de Sefaria)</Label>
      <Text style={s.meaningEn}>« {e.meaningEn} »</Text>
      <ContextBox key={e.id} e={e} translations />
      <SourceNote source={e.source} />
    </Card>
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
  btnSecondary: { backgroundColor: C.accentSoft },
  btnGhost: { backgroundColor: 'transparent' },
  btnText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  he: { writingDirection: 'rtl', textAlign: 'right', color: C.ink },
  hl: { backgroundColor: C.hl, fontWeight: '700' },
  en: { color: C.ink, fontSize: 15, lineHeight: 22 },
  fr: { color: C.accent, fontSize: 15, lineHeight: 22, marginTop: 8, fontStyle: 'italic' },
  word: { fontSize: 34, textAlign: 'center', color: C.ink, marginBottom: 8, writingDirection: 'rtl' },
  label: { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, color: C.muted, marginTop: 12, marginBottom: 4 },
  meaningFr: { fontSize: 20, fontWeight: '700', color: C.accent },
  meaningEn: { fontSize: 16, color: C.ink },
  source: { fontSize: 11, color: C.muted, marginTop: 12, lineHeight: 15 },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: C.border, borderRadius: 10, padding: 12, fontSize: 17, color: C.ink, marginVertical: 6 },
  row: { flexDirection: 'row', alignItems: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 6 },
  ctxBtn: { borderWidth: 1, borderColor: C.accent, borderRadius: 10, paddingVertical: 10, alignItems: 'center' },
  ctxBtnText: { color: C.accent, fontSize: 15, fontWeight: '600' },
  ctx: { marginTop: 8, paddingTop: 4, borderTopWidth: 1, borderTopColor: C.border },
});
