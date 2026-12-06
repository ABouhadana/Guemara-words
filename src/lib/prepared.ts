// Pages et liste principale préparées à l'avance (public/data, servies par GitHub Pages).
// Si une page n'est pas préparée, l'app la calcule comme avant.
import { getJSON, setJSON } from './storage';
import { PREPARED_BASE, preparedPath } from './shared';
import type { WordEntry } from './words';
import type { Source } from './sefaria';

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

let indexP: Promise<Set<string>> | null = null;
/** Liste des pages préparées (relue une fois par ouverture de l'app). */
export function preparedIndex(): Promise<Set<string>> {
  if (!indexP) {
    indexP = (async () => {
      const fresh = await fetchJSON<{ pages: string[] }>(`${PREPARED_BASE}/index.json`);
      if (fresh) {
        await setJSON('prep:index', fresh.pages);
        return new Set(fresh.pages);
      }
      return new Set((await getJSON<string[]>('prep:index')) ?? []);
    })();
  }
  return indexP;
}

export async function preparedPage(pageRef: string): Promise<PreparedPage | null> {
  if (!(await preparedIndex()).has(pageRef)) return null;
  const key = `prep:page:${pageRef}`;
  const hit = await getJSON<PreparedPage>(key);
  if (hit) return hit;
  const i = pageRef.lastIndexOf(' ');
  const data = await fetchJSON<PreparedPage>(`${PREPARED_BASE}/${preparedPath(pageRef.slice(0, i), pageRef.slice(i + 1))}`);
  if (data) await setJSON(key, data);
  return data;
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
