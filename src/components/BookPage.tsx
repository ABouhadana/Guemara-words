// The page of the book where a sentence stands (Koren, ArtScroll), with a red arrow on its line (owner, 30 Dec 2026).
// Only in the test copy: the pictures are private and stand beside that page. The arrow is drawn in the picture.
import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { PageViewer } from './ZoomViewer';
import { readPrivate } from '../lib/privateData';
import { PREVIEW } from '../lib/settings';

type Page = { file: string; w: number; h: number; boxes: number[][]; title: string };
type Books = Record<string, { koren?: Page; artscroll?: Page }>;
let books: Promise<Books | null> | null = null;
const load = () => (books ??= readPrivate<Books>('books.json').catch(() => { books = null; return null; }));

export function BookLinks({ p }: { p: string }) {
  const [b, setB] = useState<Books[string]>();
  const [open, setOpen] = useState<Page | null>(null);
  useEffect(() => {
    if (!PREVIEW) return;
    let on = true;
    load().then((x) => on && setB(x?.[p]));
    return () => { on = false; };
  }, [p]);
  if (!b) return null;
  const link = (name: string, x?: Page) => !!x && (
    <Pressable onPress={() => setOpen(x)} accessibilityRole="link" accessibilityLabel={`Open the page: ${x.title}`} hitSlop={4} style={({ pressed }) => [{ minHeight: 36, justifyContent: 'center' }, pressed && { opacity: 0.6 }]}>
      <Text style={{ fontSize: 14, fontWeight: '600', color: '#0B57D0', textDecorationLine: 'underline', textDecorationColor: '#0B57D0' }}>{name} page ›</Text>
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, marginTop: 4 }}>
      {link('Koren', b.koren)}
      {link('ArtScroll', b.artscroll)}
      {!!open && <PageViewer title={open.title} pages={[{ uri: `private/books/${open.file}`, w: open.w, h: open.h, boxes: open.boxes }]} onClose={() => setOpen(null)} />}
    </View>
  );
}
