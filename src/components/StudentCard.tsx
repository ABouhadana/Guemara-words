// The student's card (18 changes approved by the owner, 28-29 Dec 2026): Learn, Test and the search all use this one.
// Not shown to students: number of places, root, names of sources, weak-evidence warnings.
import React, { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import type { WordEntry } from '../lib/words';
import type { StudentLink, StudentSentence } from '../lib/studentCards';
import { sampleCard, studentNow } from '../lib/studentCards';
import { LEX_BY_N, LexEvidence, lexEntry, lexEvidence, lexInfo, loadDecisions, studentEntry } from '../lib/lexicon';
import { normFr } from '../lib/grading';
import { shortPhrase } from '../lib/shared';
import { tagFor } from '../data/word-tags';
import { DictionarySheet } from '../screens/LexPanels';
import { MoreSheet, type MoreLine } from './MoreSheet';
import { C, Card, EditPill, FrToggle, HebrewSentence, LangPill, RichHtml, SourceNote, TermRank, cap, s } from './ui';

type Sen = StudentSentence & { phrase?: { start: number; end: number }; short?: string };

/** A card by its number, for "Open card 283 ›". */
export async function cardByNumber(n: string): Promise<WordEntry | null> {
  const [info, decisions] = await Promise.all([lexInfo(), loadDecisions()]);
  const w = LEX_BY_N.get(Number(n));
  const e = w ? lexEntry(w, info[w.n], decisions[w.n]) : null;
  if (e) return e;
  const c = studentNow(n) ?? (w ? undefined : sampleCard(n));
  return c ? studentEntry(`new:${n}`, c) : null;
}

/** On a daf: what the Core card of the same word knows about this one meaning (its French, more sentences, the lines behind ⓘ). */
function useCore(e: WordEntry): Partial<WordEntry> {
  const [x, setX] = useState<Partial<WordEntry>>({});
  useEffect(() => {
    let live = true;
    if (e.kind !== 'page' || e.coreN == null) return;
    cardByNumber(String(e.coreN)).then((c) => {
      if (!live || !c) return;
      const main = normFr(c.meaningEn) === normFr(e.meaningEn);
      const alt = main ? null : c.alts?.find((a) => normFr(a.text) === normFr(e.meaningEn));
      const more = { info: c.info, rashi: c.rashi, links: c.links };
      if (main) setX({ ...more, meaningFr: c.meaningFr, examples: c.examples ?? [{ ref: c.ref, he: c.sentenceHe, hlStart: c.hlStart, hlEnd: c.hlEnd, enHtml: c.sentenceEnHtml }] });
      else if (alt) setX({ ...more, meaningFr: alt.fr, examples: alt.examples ?? [alt] });
    }).catch(() => undefined);
    return () => { live = false; };
  }, [e.id, e.coreN, e.kind, e.meaningEn]);
  return x;
}

/** The sentences of one meaning, one at a time; after the last one, the first one again (and we say so). */
function Sentences({ list, context }: { list: Sen[]; context?: boolean }) {
  const [i, setI] = useState(0);
  const [end, setEnd] = useState(false);
  const [open, setOpen] = useState(false);
  const x = list[i] ?? list[0];
  const p = x.phrase ?? shortPhrase(x.he, x.hlStart, x.hlEnd);
  const cut = x.he.slice(0, p.start).trim() !== '' || x.he.slice(p.end).trim() !== '';
  const next = () => { const last = i >= list.length - 1; setI(last ? 0 : i + 1); setEnd(last); setOpen(false); };
  return (
    <View>
      <View style={v.head}>
        <Text style={[s.label, { marginTop: 0, marginBottom: 0, flexShrink: 1 }]}>{x.ref}</Text>
        {list.length > 1 && (
          <Pressable onPress={next} hitSlop={8} accessibilityRole="button" style={({ pressed }) => [v.next, pressed && { opacity: 0.7 }]}><Text style={{ color: C.accent, fontSize: 12, fontWeight: '700' }}>Next example ›</Text></Pressable>
        )}
      </View>
      {end && <Text accessibilityLiveRegion="polite" style={{ fontSize: 13, lineHeight: 18, color: C.muted, marginBottom: 6 }}>No more examples. This is the first one again.</Text>}
      <View style={s.phraseBox}>
        <HebrewSentence text={x.he.slice(p.start, p.end)} start={x.hlStart - p.start} end={x.hlEnd - p.start} />
        {!!(x.short || x.enHtml) && <RichHtml html={x.short || x.enHtml} style={{ marginTop: 6 }} />}
        {!!x.line && <View style={v.line}><Text style={{ fontSize: 15, lineHeight: 22, color: C.ink }}><Text style={{ fontWeight: '700' }}>In the context of this phrase:</Text> {x.line}{'\u200e'}</Text></View>}
      </View>
      {context && cut && (
        <View style={{ marginTop: 14 }}>
          <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={({ pressed }) => [v.full, pressed && { opacity: 0.7 }]}><Text style={{ color: C.accent, fontSize: 15, fontWeight: '600' }}>{open ? 'Hide full context ▴' : 'Show full context ▾'}</Text></Pressable>
          {open && <View style={[s.phraseBox, { marginTop: 8 }]}><HebrewSentence text={x.he} start={x.hlStart} end={x.hlEnd} size={19} />{!!x.short && x.short !== x.enHtml && <RichHtml html={x.enHtml} style={{ marginTop: 6 }} />}</View>}
        </View>
      )}
    </View>
  );
}

function Btn({ title, count, onPress }: { title: string; count?: number; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={5} accessibilityRole="button" style={({ pressed }) => [v.btn, pressed && { opacity: 0.7 }]}>
      <Text style={v.btnText}>{title}</Text>
      {count != null && <Text style={v.count}>{count}</Text>}
      <Text style={v.btnText}>›</Text>
    </Pressable>
  );
}

const day = (d?: string) => { const x = d ? new Date(d) : null; return x && !Number.isNaN(x.getTime()) ? ` · ${x.getDate()}\u00a0${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][x.getMonth()]}\u00a0${x.getFullYear()}` : ''; };

export function WordCard({ e: e0, frDefault = false, onEdit, name }: { e: WordEntry; frDefault?: boolean; onEdit?: () => void; name?: string }) {
  const core = useCore(e0);
  const e: WordEntry = { ...e0, ...core, examples: undefined };
  const [fr, setFr] = useState(frDefault);
  const [sheet, setSheet] = useState<'more' | 'dict' | 'links' | null>(null);
  const [othersOpen, setOthersOpen] = useState(false);
  const [ev, setEv] = useState<LexEvidence | null>(null);
  const [other, setOther] = useState<{ n: string; e: WordEntry } | null>(null);
  useEffect(() => {
    let live = true;
    if (e0.coreN != null) lexEvidence().then((x) => { if (live) setEv(x[e0.coreN!] ?? null); }).catch(() => undefined);
    return () => { live = false; };
  }, [e0.coreN]);
  const me = name ?? (e.coreN != null ? `card ${e.coreN}` : 'the card');
  if (other) {
    return (
      <View>
        <Pressable onPress={() => setOther(null)} accessibilityRole="button" style={{ alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' }}><Text style={{ color: C.accent, fontSize: 16, fontWeight: '600' }}>‹ Back to {me}</Text></Pressable>
        <WordCard key={other.n} e={other.e} frDefault={fr} name={`card ${other.n}`} />
      </View>
    );
  }
  const onDaf = e.kind === 'page' || !!e.daf;
  const tag = tagFor(e.id);
  const lang = e.lang ?? tag?.lang;
  const src = e.rashi ? 'comm' : tag?.src;
  const own: Sen = {
    ref: e0.ref, he: e0.sentenceHe, hlStart: e0.hlStart, hlEnd: e0.hlEnd, enHtml: e0.sentenceEnHtml, short: e0.phraseEnHtml, line: e0.line,
    phrase: e0.phraseStart != null && e0.phraseEnd != null ? { start: e0.phraseStart, end: e0.phraseEnd } : undefined,
  };
  const more = (e0.examples ?? core.examples ?? []).filter((x) => x.ref !== own.ref || x.hlStart !== own.hlStart);
  const list = [own, ...(e.kind === 'page' ? more.filter((x) => x.ref !== own.ref).slice(0, 19) : more)];
  const others = onDaf ? [] : e.alts ?? []; // on a daf: only the meaning of this daf
  const note = fr && e.mainNoteFr ? e.mainNoteFr : e.mainNote;
  const lines: MoreLine[] = [
    ...(e.info ?? []),
    ...(note ? [{ k: 'Note', en: note }] : []),
    ...others.filter((a) => a.note).map((a) => ({ k: `Note on “${cap(a.text)}”`, en: fr && a.noteFr ? a.noteFr : a.note })),
    ...(src ? [{ k: 'Used mostly in', en: `${src === 'rashi' ? 'Rashi' : 'Rashi and Tosafot'}. This word is rare in the Gemara itself.` }] : []),
  ];
  // the French of an old daf card was made by a machine and never checked: not shown
  const frOk = e.kind === 'page' ? !!core.meaningFr || (!!e0.corrected && !!e0.meaningFr) : !e.frNotChecked && !!e.meaningFr;
  const dict = !!ev && (!!ev.frank?.length || !!ev.jas);
  const open = async (l: StudentLink) => { const x = await cardByNumber(l.n); if (x) { setSheet(null); setOther({ n: l.n, e: x }); } };
  return (
    <>
      {!!e.daf && <Text style={[s.label, { marginTop: 8, marginBottom: 8 }]}>{e.daf}</Text>}
      <Card>
        <View style={[s.row, { justifyContent: 'space-between', alignItems: 'center', gap: 6 }]}>
          <View style={[s.row, { gap: 6, alignItems: 'center', flexShrink: 1 }]}>{onEdit && <EditPill onPress={onEdit} />}{lang && <LangPill lang={lang} />}</View>
          <FrToggle on={fr} onChange={setFr} />
        </View>
        <View pointerEvents="box-none" style={v.word}>
          <Text style={[s.word, { marginBottom: 0, lineHeight: 42 }]}>{e.he}</Text>
          {!!e.alsoWritten && <Text style={v.quiet}>also written {e.alsoWritten}{'\u200e'}</Text>}
          {!!e.abbr && <Text style={v.quiet}>abbr. {e.abbr}{'\u200e'}</Text>}
        </View>
        <TermRank e={e} />
        <View style={v.mean}>
          <Text style={v.lb}>Meaning</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <Text style={{ fontSize: 22, lineHeight: 28, fontWeight: '700', color: C.ink, flexShrink: 1 }}>{cap(e.meaningEn)}</Text>
            {lines.length > 0 && <Pressable onPress={() => setSheet('more')} accessibilityRole="button" accessibilityLabel="More on this word" style={v.i}><Text style={{ color: '#0B5FD7', fontSize: 22, lineHeight: 26, fontWeight: '600' }}>ⓘ</Text></Pressable>}
          </View>
          {fr && (frOk ? (<><Text style={[v.lb, { marginTop: 8 }]}>French</Text><Text style={s.meaningFr2}>{cap(e.meaningFr)}</Text></>) : <Text style={{ fontSize: 15, color: C.muted, marginTop: 8 }}>French not checked yet</Text>)}
          <Text style={{ fontSize: 13, lineHeight: 18, fontWeight: '600', marginTop: 8, color: e.rav ? C.goodInk : C.muted }}>
            {e.rav ? `✓ Meaning ${e.rav.set ? 'set' : 'confirmed'} by R. Jessurun${day(e.rav.date)}${e.rav.set && e.rav.was ? ` (was: ${e.rav.was})` : ''}` : 'Not reviewed yet'}
          </Text>
        </View>
        {(!!e.links?.length || dict) && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
            {!!e.links?.length && <Btn title="🔗 Linked" count={e.links.length} onPress={() => setSheet('links')} />}
            {dict && <Btn title="📖 Dictionary" onPress={() => setSheet('dict')} />}
          </View>
        )}
        <View style={{ marginTop: 16 }}><Sentences key={list.length} list={list} context /></View>
        {others.length > 0 && (
          <View style={v.others}>
            <Pressable onPress={() => setOthersOpen(!othersOpen)} accessibilityRole="button" accessibilityState={{ expanded: othersOpen }} style={v.othersHead}>
              <Text style={{ fontSize: 15, fontWeight: '600', color: C.ink }}>Other meanings ({others.length})</Text><Text style={{ fontSize: 15, color: C.ink }}>{othersOpen ? '▴' : '▾'}</Text>
            </Pressable>
            {othersOpen && others.map((a) => (
              <View key={a.text} style={{ borderTopWidth: 1, borderTopColor: C.sandLine, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 12, gap: 6 }}>
                <Text style={{ fontSize: 17, fontWeight: '700', color: C.ink }}>{cap(a.text)}</Text>
                {fr && (a.fr ? <Text style={s.meaningFr2}>{cap(a.fr)}</Text> : <Text style={{ fontSize: 15, color: C.muted }}>French not checked yet</Text>)}
                <Sentences list={a.examples ?? [{ ref: a.ref, he: a.he, hlStart: a.hlStart, hlEnd: a.hlEnd, enHtml: a.enHtml }]} />
              </View>
            ))}
          </View>
        )}
        <SourceNote source={e.source} frChecked={frOk} />
      </Card>
      {sheet === 'more' && <MoreSheet word={e.he} lines={lines} onClose={() => setSheet(null)} />}
      {sheet === 'dict' && ev && <DictionarySheet ev={ev} word={e.he} onClose={() => setSheet(null)} />}
      {sheet === 'links' && <LinkedSheet links={e.links!} onClose={() => setSheet(null)} onOpen={open} />}
    </>
  );
}

function LinkedSheet({ links, onClose, onOpen }: { links: StudentLink[]; onClose: () => void; onOpen: (l: StudentLink) => void }) {
  const [found, setFound] = useState<Record<string, WordEntry | null>>({});
  useEffect(() => { let live = true; links.forEach((l) => cardByNumber(l.n).then((e) => { if (live) setFound((x) => ({ ...x, [l.n]: e })); }).catch(() => undefined)); return () => { live = false; }; }, [links]);
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(31,36,48,0.45)' }}>
        <Pressable onPress={onClose} accessibilityLabel="Close" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} />
        <View accessibilityViewIsModal style={v.sheet}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text accessibilityRole="header" style={{ fontSize: 19, fontWeight: '700', color: C.ink }}>{links.length > 1 ? 'Linked words' : 'Linked word'}</Text>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 22, color: C.muted }}>✕</Text></Pressable>
          </View>
          {links.map((l, i) => {
            const e = found[l.n];
            return (
              <View key={l.n} style={{ paddingVertical: 10, gap: 6, borderTopWidth: i ? 1 : 0, borderTopColor: C.border }}>
                <Text style={{ fontSize: 26, lineHeight: 38, color: C.ink, textAlign: 'left' }}>{e?.he ?? l.he ?? ''}</Text>
                <Text style={{ fontSize: 17, fontWeight: '700', color: C.ink }}>{cap(e?.meaningEn ?? l.en ?? '')}</Text>
                <Text style={{ fontSize: 15, fontWeight: '600', color: C.goodInk }}>{l.rel === 'same' ? '=' : '≈'} {l.text}</Text>
                {!!e && <View style={{ flexDirection: 'row', marginTop: 4 }}><Btn title={`Open card ${l.n}`} onPress={() => onOpen(l)} /></View>}
              </View>
            );
          })}
        </View>
      </View>
    </Modal>
  );
}

const v = StyleSheet.create({
  word: { minHeight: 84, marginTop: -14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  quiet: { color: C.muted, fontSize: 13, textAlign: 'center', marginTop: 2 },
  mean: { marginTop: 6, minHeight: 84, backgroundColor: C.goodPale, borderWidth: 1, borderColor: C.goodLine, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14 },
  lb: { fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, color: C.goodInk },
  i: { width: 44, height: 44, marginVertical: -8, alignItems: 'center', justifyContent: 'center' },
  btn: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.accent, borderRadius: 8, paddingHorizontal: 10, backgroundColor: '#fff' },
  btnText: { color: C.accent, fontSize: 14, fontWeight: '600' },
  count: { color: C.accent, fontSize: 12, fontWeight: '700', backgroundColor: C.accentSoft, borderRadius: 9, overflow: 'hidden', paddingHorizontal: 7, paddingVertical: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 30, marginBottom: 6 },
  next: { minHeight: 30, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: C.accentLine, backgroundColor: C.accentPale },
  line: { borderTopWidth: 1, borderTopColor: C.border, marginTop: 10, paddingTop: 8 },
  full: { minHeight: 44, borderWidth: 1, borderColor: C.accent, borderRadius: 10, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  others: { marginTop: 14, borderWidth: 1, borderColor: C.sandLine, borderRadius: 12, backgroundColor: C.sandPale, overflow: 'hidden' },
  othersHead: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  sheet: { width: '100%', maxWidth: 560, maxHeight: '80%', backgroundColor: C.bg, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24 },
});
