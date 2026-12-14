// The ArtScroll and Frank pictures of a card (2026-12-13).
// On the card: the ArtScroll section the word is in (quoted words in yellow) / the whole Frank entry.
// Tap → full screen (pinch, double-tap, turn the phone sideways). "Whole page ›" → the page or pages it comes from,
// as wide as the screen, scrolling from top to bottom. Frank's "SEE:" references are buttons that open their entry.
import React, { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { C, s } from './ui';
import { PageViewer, ViewerAction, ZoomViewer } from './ZoomViewer';
import { ArtCrop, FrankCrop, PicCrop, preparedUrl } from '../lib/lexicon';

type Open =
  | { kind: 'zoom'; title: string; crop: PicCrop; label: string; see?: FrankCrop['see'] }
  | { kind: 'pages'; title: string; crop: PicCrop; boxes: 'mark' | 'frame'; back?: Open };

const link = { color: C.accent, fontSize: 14, fontWeight: '600' as const };

function Viewer({ open, setOpen }: { open: Open | null; setOpen: (o: Open | null) => void }) {
  if (!open) return null;
  if (open.kind === 'zoom') {
    const actions: ViewerAction[] = [
      { label: open.crop.pages.length > 1 ? 'Whole pages ›' : 'Whole page ›', onPress: () => setOpen({ kind: 'pages', title: open.title, crop: open.crop, boxes: open.see ? 'frame' : 'mark', back: open }) },
      ...(open.see ?? []).filter((x) => x.crop).map((x) => ({ label: `See also: ${x.label} ›`, onPress: () => setOpen({ kind: 'zoom' as const, title: `Frank · ${x.label}`, crop: x.crop!, label: `Frank, entry ${x.label}`, see: [] }) })),
    ];
    return <ZoomViewer title={open.title} uri={preparedUrl(open.crop.file)} imgW={open.crop.w} imgH={open.crop.h} label={open.label} actions={actions} onClose={() => setOpen(null)} />;
  }
  return (
    <PageViewer
      title={open.title}
      boxStyle={open.boxes}
      pages={open.crop.pages.map((p) => ({ uri: preparedUrl(p.file), w: p.w, h: p.h, boxes: p.boxes }))}
      actions={open.back ? [{ label: '‹ Back to the entry', onPress: () => setOpen(open.back!) }] : undefined}
      onClose={() => setOpen(null)}
    />
  );
}

/** ArtScroll: marks [page, x, y, w, h] → boxes per page */
function artPages(c: ArtCrop): PicCrop {
  return { ...c, pages: c.pages.map((p, i) => ({ ...p, boxes: (c.marks ?? []).filter((m) => m[0] === i).map((m) => [m[1], m[2], m[1] + m[3], m[2] + m[4]]) })) };
}

export function ArtPicture({ crop, where, boxW }: { crop: ArtCrop; where: string; boxW: number }) {
  const [open, setOpen] = useState<Open | null>(null);
  const c = artPages(crop);
  const title = `ArtScroll · ${where}`;
  const zoom: Open = { kind: 'zoom', title, crop: c, label: `ArtScroll, ${where}, the section with the quoted words in yellow` };
  return (
    <>
      <Pressable onPress={() => setOpen(zoom)} accessibilityRole="imagebutton" accessibilityLabel={`ArtScroll, ${where}, the section with the quoted words in yellow. Tap to enlarge`}>
        <Image source={{ uri: preparedUrl(c.file) }} style={{ width: boxW, height: (boxW * c.h) / c.w, borderRadius: 4, borderWidth: 1, borderColor: '#D8D2C4', backgroundColor: '#fff' }} resizeMode="contain" />
      </Pressable>
      <View style={[s.row, { justifyContent: 'space-between', gap: 12 }]}>
        <Text style={[s.muted, { fontSize: 13, flex: 1 }]}>Your recording · quoted words in yellow</Text>
        <Pressable onPress={() => setOpen(zoom)} hitSlop={8}><Text style={link}>Enlarge ›</Text></Pressable>
        <Pressable onPress={() => setOpen({ kind: 'pages', title, crop: c, boxes: 'mark' })} hitSlop={8}><Text style={link}>{c.pages.length > 1 ? 'Whole pages ›' : 'Whole page ›'}</Text></Pressable>
      </View>
      <Viewer open={open} setOpen={setOpen} />
    </>
  );
}

export function FrankPicture({ crop, page, head, boxW, sense }: { crop: FrankCrop; page: number; head: string; boxW: number; sense?: number | null }) {
  const [open, setOpen] = useState<Open | null>(null);
  const title = `Frank · page ${page}`;
  const zoom: Open = { kind: 'zoom', title, crop, label: `Frank page ${page}, entry ${head}`, see: crop.see ?? [] };
  const pagesLabel = crop.pages.length > 1 ? `Pages ${crop.pages.map((p) => Number(p.file.match(/p(\d+)\.jpg$/)?.[1] ?? 0)).join(', ')}` : `Page ${page}`;
  return (
    <>
      <Pressable onPress={() => setOpen(zoom)} accessibilityRole="imagebutton" accessibilityLabel={`Frank page ${page}, entry ${head}. Tap to enlarge`}>
        <Image source={{ uri: preparedUrl(crop.file) }} style={{ width: boxW, height: (boxW * crop.h) / crop.w, borderRadius: 4, borderWidth: 1, borderColor: '#D8D2C4', backgroundColor: '#fff' }} resizeMode="contain" />
      </Pressable>
      <View style={[s.row, { justifyContent: 'space-between', gap: 12 }]}>
        <Text style={[s.muted, { fontSize: 13, flex: 1 }]}>{pagesLabel}{sense ? ` · sense ${sense}` : ''}</Text>
        <Pressable onPress={() => setOpen(zoom)} hitSlop={8}><Text style={link}>Enlarge ›</Text></Pressable>
        <Pressable onPress={() => setOpen({ kind: 'pages', title, crop, boxes: 'frame' })} hitSlop={8}><Text style={link}>{crop.pages.length > 1 ? 'Whole pages ›' : 'Whole page ›'}</Text></Pressable>
      </View>
      {!!crop.see?.length && (
        <View style={[s.row, { flexWrap: 'wrap', gap: 8 }]}>
          {crop.see.map((x, i) =>
            x.crop ? (
              <Pressable key={i} onPress={() => setOpen({ kind: 'zoom', title: `Frank · ${x.label}`, crop: x.crop!, label: `Frank, entry ${x.label}`, see: [] })} accessibilityRole="button" style={{ borderWidth: 1, borderColor: C.accent, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 5 }}>
                <Text style={{ color: C.accent, fontSize: 14 }}>See also: <Text style={{ fontSize: 16 }}>{x.label}</Text> ›</Text>
              </Pressable>
            ) : (
              <Text key={i} style={[s.muted, { fontSize: 14, paddingVertical: 5 }]}>See also: <Text style={{ fontSize: 16 }}>{x.label}</Text></Text>
            ),
          )}
        </View>
      )}
      <Viewer open={open} setOpen={setOpen} />
    </>
  );
}
