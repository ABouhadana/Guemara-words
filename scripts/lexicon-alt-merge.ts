// Puts the results of scripts/lexicon-alt.ts (PRIVATE_DIR/results/lexicon-alt.json) into the app's data:
//   public/data/lexicon-sources.json  other meanings: their Gemara sentence (with "other form" and an ArtScroll badge
//                                     when ArtScroll confirms it), "New meaning to review" on cards already reviewed,
//                                     or "no Gemara sentence found" (searched); meanings that only reword the main
//                                     meaning leave the list
//   public/data/lexicon.json          those rewordings ("nuances", shown with the main meaning's ⓘ note), and a
//                                     sentence for the Lexique words whose exact form is not in the Bavli
//                                     (gemaraForm for the 2 words replaced by the Gemara's form, owner 2026-12-14)
// Free (no AI). Env: PRIVATE_DIR.
import fs from 'node:fs';
import path from 'node:path';
import { PRIVATE } from './v4';

type Res = {
  id: string; n: number; kind: 'alt' | 'main'; meaning: string; status: 'found' | 'same' | 'not-found' | 'disputed';
  ref?: string; he?: string; hlStart?: number; hlEnd?: number; enHtml?: string; form?: string; exact?: boolean;
  artscroll?: string; display?: string; searched: number; read?: number; forms?: string[]; doubt?: { ref: string }[];
};
const PUB = 'public/data';
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(PUB, f), 'utf8'));
const results: Record<string, Res> = JSON.parse(fs.readFileSync(path.join(PRIVATE, 'results', 'lexicon-alt.json'), 'utf8'));
const sources = read('lexicon-sources.json');
const lexicon = read('lexicon.json');
const reviews = read('lexicon-reviews.json');
const reviewed = (n: number) => ['confirmed', 'changed'].includes(reviews.words?.[String(n)]?.status);
const count = { found: 0, same: 0, searched: 0, main: 0, isNew: 0, artscroll: 0 };

for (const [k, w] of Object.entries<{ other?: Record<string, unknown>[] }>(sources.words)) {
  if (!w.other?.length) continue;
  const keep: Record<string, unknown>[] = [];
  w.other.forEach((o, i) => {
    const r = results[`${k}#${i}`];
    if (!r || r.meaning !== o.text) return void keep.push(o);
    if (r.status === 'same') {
      const info = lexicon.words[k];
      (info.nuances ??= []).some((x: { text: string }) => x.text === r.meaning) || info.nuances.push({ text: r.meaning, ...(r.ref ? { ref: r.ref } : {}) });
      count.same++;
      return;
    }
    if (r.status === 'found' && r.ref && r.he) {
      const badges = [...((o.badges as string[]) ?? (o.sources as string[]) ?? [])];
      if (r.artscroll && !badges.includes('ArtScroll')) badges.push('ArtScroll'), count.artscroll++;
      const x: Record<string, unknown> = { ...o, ref: r.ref, he: r.he, hlStart: r.hlStart, hlEnd: r.hlEnd, enHtml: r.enHtml, badges };
      delete x.detail; delete x.searched; delete x.disputed; delete x.read; delete x.places; delete x.forms; delete x.unread;
      if (!r.exact && r.form) x.form = r.form;
      if (reviewed(Number(k))) x.isNew = true, count.isNew++;
      keep.push(x);
      count.found++;
      return;
    }
    const x: Record<string, unknown> = { ...o, searched: true, places: r.searched, read: r.read, ...((r as { unread?: number }).unread ? { unread: (r as { unread?: number }).unread } : {}), ...(r.forms?.length ? { forms: r.forms } : {}) };
    if (r.status === 'disputed' && r.doubt?.length) x.disputed = [...new Set(r.doubt.map((d) => d.ref))].slice(0, 3);
    keep.push(x);
    count.searched++;
  });
  w.other = keep;
}

for (const r of Object.values(results)) {
  if (r.kind !== 'main' || r.status !== 'found' || !r.ref || !r.he) continue;
  const info = lexicon.words[String(r.n)];
  info.contexts = [{ ref: r.ref, he: r.he, hlStart: r.hlStart, hlEnd: r.hlEnd, enHtml: r.enHtml, meaning: r.meaning }];
  info.count = Math.max(info.count ?? 0, r.searched);
  info.vowels = 'differs';
  if (r.display) info.gemaraForm = r.display;
  count.main++;
}

fs.writeFileSync(path.join(PUB, 'lexicon-sources.json'), JSON.stringify(sources));
fs.writeFileSync(path.join(PUB, 'lexicon.json'), JSON.stringify(lexicon));
console.log(count);
