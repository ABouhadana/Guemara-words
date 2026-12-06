// Accès à Sefaria : seule source des textes, traductions et exemples.
// Règles : tout ce qui est téléchargé reste en cache sur le téléphone, 1,5 s minimum
// entre deux appels, jamais de téléchargement en masse.
import { getJSON, setJSON } from './storage';
import { stripHtml } from './hebrew';
import { BAVLI_SEGMENT_RE } from '../data/tractates';

const BASE = 'https://www.sefaria.org';
const MIN_GAP_MS = 1500;
const TIMEOUT_MS = 20000;

/** fetch avec délai maximal : Sefaria qui ne répond pas donne une erreur claire au lieu d'un écran bloqué. */
async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } catch (e: any) {
    if (e?.name === 'AbortError') throw new Error('Sefaria ne répond pas (20 s). Vérifiez la connexion et réessayez.');
    throw new Error(`Impossible de joindre Sefaria : ${e?.message ?? e}`);
  } finally {
    clearTimeout(t);
  }
}
let lastCall = 0;
let chain: Promise<unknown> = Promise.resolve();

/** Met les appels en file et garantit l'intervalle entre deux appels réseau. */
function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = async () => {
    const wait = lastCall + MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
    return fn();
  };
  const p = chain.then(run, run);
  chain = p.catch(() => undefined);
  return p;
}

async function cachedGet<T>(path: string): Promise<T> {
  const key = `http:${path}`;
  const hit = await getJSON<T>(key);
  if (hit) return hit;
  const data = await throttled(async () => {
    const res = await fetchWithTimeout(BASE + path, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Sefaria ${res.status} pour ${path}`);
    return (await res.json()) as T;
  });
  await setJSON(key, slim(data));
  return data;
}

/** Ne garde dans le cache que ce que l'app utilise (les réponses complètes sont lourdes). */
function slim<T>(data: T): T {
  const d = data as unknown as V3Response;
  if (!d || !Array.isArray(d.versions)) return data;
  return {
    ref: d.ref,
    versions: d.versions.map((v) => ({ language: v.language, versionTitle: v.versionTitle, license: v.license, text: v.text })),
  } as unknown as T;
}

type V3Version = {
  language: string;
  versionTitle: string;
  license?: string;
  text: string | string[] | string[][];
};
type V3Response = { ref: string; heRef?: string; versions: V3Version[]; warnings?: unknown[] };

export type Segment = {
  ref: string; // ex. « Beitzah 14a:3 »
  he: string; // araméen vocalisé, sans HTML
  enHtml: string; // anglais Sefaria avec <b> (traduction littérale en gras)
  en: string; // anglais Sefaria sans HTML
};

export type Source = { heVersion: string; enVersion: string; enLicense: string };

export type Page = { ref: string; segments: Segment[]; source: Source };

function flat(t: V3Version['text'] | undefined): string[] {
  if (t == null) return [];
  if (typeof t === 'string') return [t];
  return (t as unknown[]).flatMap((x) => (Array.isArray(x) ? (x as string[]) : [x as string]));
}

function textUrl(ref: string, lang: 'hebrew' | 'english') {
  const r = encodeURIComponent(ref.replace(/ /g, '_'));
  return `/api/v3/texts/${r}?version=${lang}&return_format=strip_only_footnotes`;
}

/** Deux appels (l'API ne renvoie qu'une version par appel) : araméen puis anglais. */
async function fetchBoth(ref: string) {
  const heData = await cachedGet<V3Response>(textUrl(ref, 'hebrew'));
  const enData = await cachedGet<V3Response>(textUrl(ref, 'english'));
  const he = heData.versions?.find((v) => v.language === 'he' || v.language === 'hebrew');
  const en = enData.versions?.find((v) => v.language === 'en' || v.language === 'english');
  if (!he) throw new Error(`Pas de texte araméen pour ${ref}`);
  if (!en) throw new Error(`Pas de traduction anglaise pour ${ref}`);
  return { he, en };
}

/** Page entière (ex. « Beitzah 14a ») : araméen + anglais, segment par segment. */
export async function getPage(pageRef: string): Promise<Page> {
  const { he, en } = await fetchBoth(pageRef);
  const heT = flat(he.text);
  const enT = flat(en.text);
  const segments: Segment[] = heT.map((h, i) => ({
    ref: `${pageRef}:${i + 1}`,
    he: stripHtml(h),
    enHtml: enT[i] ?? '',
    en: stripHtml(enT[i] ?? ''),
  }));
  return {
    ref: pageRef,
    segments,
    source: { heVersion: he.versionTitle, enVersion: en.versionTitle, enLicense: en.license ?? 'CC-BY-NC' },
  };
}

/** Un seul segment (ex. « Gittin 43a:17 »). */
export async function getSegment(ref: string): Promise<Segment & { source: Source }> {
  const { he, en } = await fetchBoth(ref);
  const h = flat(he.text)[0] ?? '';
  const e = flat(en.text)[0] ?? '';
  return {
    ref,
    he: stripHtml(h),
    enHtml: e,
    en: stripHtml(e),
    source: { heVersion: he.versionTitle, enVersion: en.versionTitle, enLicense: en.license ?? 'CC-BY-NC' },
  };
}

/** Rashi ou Tosafot sur la page : liste de commentaires (hébreu sans HTML). */
export async function getCommentary(kind: 'Rashi' | 'Tosafot', pageRef: string): Promise<string[]> {
  const ref = `${kind} on ${pageRef}`;
  const r = encodeURIComponent(ref.replace(/ /g, '_'));
  const data = await cachedGet<V3Response>(`/api/v3/texts/${r}?version=hebrew&return_format=strip_only_footnotes`);
  const he = data.versions.find((v) => v.language === 'he' || v.language === 'hebrew');
  return flat(he?.text).map(stripHtml).filter(Boolean);
}

type SearchHit = { _source: { ref: string; lang?: string } };
type SearchResponse = { hits: { hits: SearchHit[] } };

/** Recherche Sefaria limitée au Talmud Bavli. Renvoie des références de segments. */
export async function searchBavli(word: string, size = 20): Promise<string[]> {
  const refs = await searchField(word, 'exact', size);
  return refs.length ? refs : searchField(word, 'naive_lemmatizer', size);
}

async function searchField(word: string, field: 'exact' | 'naive_lemmatizer', size: number): Promise<string[]> {
  const body = {
    query: word,
    type: 'text',
    field,
    filters: ['Talmud/Bavli'],
    filter_fields: ['path'],
    size,
    slop: 0,
  };
  const data = await throttled(async () => {
    const res = await fetchWithTimeout(`${BASE}/api/search-wrapper`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Recherche Sefaria ${res.status}`);
    return (await res.json()) as SearchResponse;
  });
  const refs: string[] = [];
  for (const h of data.hits?.hits ?? []) {
    const ref = h._source?.ref;
    // Seulement le texte du Bavli lui-même (pas Rashi, Tosafot, etc.)
    if (ref && BAVLI_SEGMENT_RE.test(ref) && !refs.includes(ref)) refs.push(ref);
  }
  return refs;
}

/** Référence mémorisée pour un mot de la liste (pour ne pas refaire la recherche). */
export async function getSavedRef(wordId: string): Promise<string | null> {
  return getJSON<string>(`ref:${wordId}`);
}
export async function saveRef(wordId: string, ref: string): Promise<void> {
  await setJSON(`ref:${wordId}`, ref);
}
