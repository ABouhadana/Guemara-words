import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { C, Loading, s } from '../components/ui';
import {
  LEX_BY_N, LexDecisions, LexEvidence, LexInfo, LexSession, LexSources, getLexSession, isLexId, lexEvidence, lexInfo, lexN, lexSources,
  loadDecisions, saveLexSession,
} from '../lib/lexicon';
import { Reviews, editorToken, loadReviews } from '../lib/corrections';
import { Target, pageOfRef, targetId, validatedIndex } from '../lib/edit';
import { preparedPage } from '../lib/prepared';
import { reviewKey } from '../lib/corrections';
import { EditCard, Saved } from './EditCard';

/** A card from its list id: "lx:N" (Core) or "dt:<card id>@<ref>" (daf term). */
async function targetOf(id: string): Promise<Target | null> {
  if (isLexId(id)) return LEX_BY_N.has(lexN(id)) ? { kind: 'core', n: lexN(id) } : null;
  const key = id.slice(3);
  const ref = key.slice(key.lastIndexOf('@') + 1);
  const page = await preparedPage(pageOfRef(ref));
  const e = page?.page.find((x) => reviewKey(x) === key);
  return e ? { kind: 'daf', e } : null;
}

/** Review, one word at a time: a review list (Continue / Start) or one word opened from the search. */
export default function LexReviewScreen({ single, onPause }: { single?: string | null; onPause: () => void }) {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [sess, setSess] = useState<LexSession | null | undefined>(undefined);
  const [info, setInfo] = useState<Record<string, LexInfo> | null>(null);
  const [sources, setSources] = useState<Record<string, LexSources>>({});
  const [decisions, setDecisions] = useState<LexDecisions | null>(null);
  const [reviews, setReviews] = useState<Reviews | null>(null);
  const [evidence, setEvidence] = useState<Record<string, LexEvidence>>({});
  const [target, setTarget] = useState<Target | null | undefined>(undefined);

  useEffect(() => {
    lexEvidence().then(setEvidence);
    editorToken().then(setToken);
    (single ? Promise.resolve(null) : getLexSession()).then(setSess);
    lexInfo().then(setInfo);
    lexSources().then(setSources);
    loadDecisions().then(setDecisions);
    loadReviews().then(setReviews);
  }, [single]);

  const id = single ?? (sess && sess.idx < sess.ids.length ? sess.ids[sess.idx] : null);
  useEffect(() => {
    if (!id) return setTarget(null);
    setTarget(undefined);
    targetOf(id).then(setTarget).catch(() => setTarget(null));
  }, [id]);

  const validated = useMemo(() => (decisions && reviews ? validatedIndex(decisions, reviews) : new Map()), [decisions, reviews]);

  if (token === undefined || (!single && sess === undefined) || !info || !decisions || !reviews) return <Loading message="Loading…" />;
  if (!token) return <Centered text="Editor mode is off on this device. Enter your GitHub token in Settings → Editor mode." />;
  if (!single && (!sess || !sess.ids.length)) return <Centered text="No review list. Go back and build one." action="‹ Back" onAction={onPause} />;
  if (!single && sess && sess.idx >= sess.ids.length) {
    return <Centered text={`Done: you went through all ${sess.ids.length} words of this list.`} action="Back to the Verify home" onAction={async () => { await saveLexSession(null); onPause(); }} />;
  }
  if (target === undefined) return <Loading message="Loading the card…" />;
  // the card shown must be the card of the list position: just after ‹ › the previous card is still loaded for one
  // moment, and the card must not open with it (its meaning and choices were then those of the previous word)
  const shownId = target === null ? null : targetId(target);
  if (target !== null && shownId !== id) return <Loading message="Loading the card…" />;

  const go = async (idx: number) => {
    if (single || !sess) return onPause();
    const next = { ...sess, idx: Math.max(0, Math.min(idx, sess.ids.length)) };
    setSess(next);
    await saveLexSession(next);
  };
  if (target === null) {
    return <Centered text="This card could not be found (the daf may have been prepared again)." action={single ? '‹ Back' : 'Next word ›'} onAction={() => go((sess?.idx ?? 0) + 1)} />;
  }
  const onSaved = (x: Saved) => {
    if (x.decisions) setDecisions(x.decisions);
    if (x.reviews) setReviews(x.reviews);
  };
  const pos = sess?.idx ?? 0;
  const total = sess?.ids.length ?? 1;
  const nextId = !single && sess ? sess.ids[pos + 1] : undefined;
  const nextText = single ? 'then back to the search' : nextId ? `then next word${isLexId(nextId) ? `: N° ${lexN(nextId)}` : ''}` : 'last word of the list';
  const n = target.kind === 'core' ? target.n : null;
  const where = target.kind === 'core' ? `Série ${String(LEX_BY_N.get(target.n)!.series).padStart(2, '0')}` : pageOfRef(target.e.ref);

  const top = (
    <View style={[s.row, { gap: 4 }]}>
      <Pressable onPress={onPause} accessibilityLabel={single ? 'Back to the search' : 'Pause and go to the Verify home'} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: 10, borderRadius: 999, backgroundColor: C.accentSoft }}>
        <Text style={{ color: C.accent, fontSize: 14, fontWeight: '600' }}>{single ? '‹ Search' : '❚❚ Pause'}</Text>
      </Pressable>
      <Text style={[s.muted, { flex: 1, textAlign: 'center', fontSize: 14 }]}>{single ? where : `${where} · ${pos + 1} / ${total}`}</Text>
      {!single && (
        <>
          <Pressable onPress={() => go(pos - 1)} disabled={pos === 0} accessibilityLabel="Previous word" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', opacity: pos === 0 ? 0.3 : 1 }}>
            <Text style={{ color: C.accent, fontSize: 24 }}>‹</Text>
          </Pressable>
          <Pressable onPress={() => go(pos + 1)} accessibilityLabel="Next word" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.accent, fontSize: 24 }}>›</Text>
          </Pressable>
        </>
      )}
    </View>
  );

  return (
    <EditCard
      key={shownId!}
      target={target}
      token={token}
      decisions={decisions}
      reviews={reviews}
      validated={validated}
      info={n != null ? info[n] : undefined}
      src={n != null ? sources[n] : undefined}
      ev={n != null ? evidence[n] : undefined}
      top={top}
      nextText={nextText}
      onSaved={onSaved}
      onSkip={() => go(pos + 1)}
      onConfirmed={() => go(pos + 1)}
    />
  );
}

function Centered({ text, action, onAction }: { text: string; action?: string; onAction?: () => void }) {
  return (
    <View style={s.center}>
      <Text style={[s.body, { textAlign: 'center' }]}>{text}</Text>
      {!!action && (
        <Pressable onPress={onAction} style={[s.btn, { marginTop: 16, paddingHorizontal: 24 }]}>
          <Text style={s.btnText}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}
