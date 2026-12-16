// Pages et liste principale préparées à l'avance (public/data, servies par GitHub Pages).
// Si une page n'est pas préparée, l'app la calcule comme avant.
import { getJSON, setJSON } from './storage';
import { PREPARED_BASE, preparedPath } from './shared';
import type { WordEntry } from './words';
import type { Source } from './sefaria';
import { setCountedTags, setLexCountedTags, CountedTags } from '../data/word-tags';

export type PreparedPage = { ref: string; source: Source; master: WordEntry[]; page: WordEntry[] };

async function fetchJSON<T>(url: string): Promise<T | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

type Index = { pages: Set<string>; updated: string };
let indexP: Promise<Index> | null = null;
/** Liste des pages préparées (relue une fois par ouverture de l'app). */
function loadIndex(): Promise<Index> {
  if (!indexP) {
    indexP = (async () => {
      const fresh = await fetchJSON<{ pages: string[]; updated?: string }>(`${PREPARED_BASE}/index.json`);
      if (fresh) {
        await setJSON('prep:index', fresh);
        return { pages: new Set(fresh.pages), updated: fresh.updated ?? '' };
      }
      const old = await getJSON<{ pages: string[]; updated?: string }>('prep:index');
      return { pages: new Set(old?.pages ?? []), updated: old?.updated ?? '' };
    })();
  }
  return indexP;
}

export async function preparedIndex(): Promise<Set<string>> {
  return (await loadIndex()).pages;
}

/** Page préparée ; la copie gardée sur l'appareil est rechargée dès que les données publiées changent. */
export async function preparedPage(pageRef: string): Promise<PreparedPage | null> {
  const idx = await loadIndex();
  if (!idx.pages.has(pageRef)) return null;
  const key = `prep:page:${pageRef}`;
  const hit = await getJSON<{ updated: string; data: PreparedPage }>(key);
  if (hit?.data && hit.updated === idx.updated) return hit.data;
  const i = pageRef.lastIndexOf(' ');
  const data = await fetchJSON<PreparedPage>(`${PREPARED_BASE}/${preparedPath(pageRef.slice(0, i), pageRef.slice(i + 1))}`);
  if (data) await setJSON(key, { updated: idx.updated, data });
  return data ?? hit?.data ?? null;
}

let masterP: Promise<Record<string, WordEntry>> | null = null;
/** Fiches générales des 200 mots (une phrase du Bavli par mot). */
export function preparedMaster(): Promise<Record<string, WordEntry>> {
  if (!masterP) {
    masterP = (async () => {
      const fresh = await fetchJSON<{ entries: Record<string, WordEntry> }>(`${PREPARED_BASE}/master.json`);
      if (fresh) {
        await setJSON('prep:master', fresh.entries);
        return fresh.entries;
      }
      return (await getJSON<Record<string, WordEntry>>('prep:master')) ?? {};
    })();
  }
  return masterP;
}

/**
 * Rashi/Tosafot labels counted in the Sefaria export (Bavli vs. commentaries) by the preparation script.
 * Loaded once; until then (or offline) the built-in labels are used.
 */
export async function loadCountedTags(): Promise<void> {
  const fresh = await fetchJSON<CountedTags>(`${PREPARED_BASE}/tags.json`);
  if (fresh) await setJSON('prep:tags', fresh);
  const t = fresh ?? (await getJSON<CountedTags>('prep:tags'));
  if (t) setCountedTags(t);
  // the same for the Lexique words (Core vocabulary)
  const lex = await fetchJSON<CountedTags>(`${PREPARED_BASE}/lex-tags.json`);
  if (lex) await setJSON('prep:lex-tags', lex);
  const l = lex ?? (await getJSON<CountedTags>('prep:lex-tags'));
  if (l) setLexCountedTags(l);
}
