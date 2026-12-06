// Préparation à l'avance des pages et de la liste principale (exécuté sur GitHub Actions).
// Tout vient de Sefaria ; Claude ne fait que choisir des passages, vérifiés mot pour mot ;
// le français vient de Google Translate. Résultat : public/data/*.json, servi avec l'app.
//
// Variables : ANTHROPIC_API_KEY, GOOGLE_TRANSLATE_KEY (obligatoires)
//             PAGES (ex. « Beitzah,Berakhot » ou « Beitzah:14a-20b »), CLAUDE_MODEL,
//             MAX_MINUTES (durée max, puis on s'arrête proprement), COMMIT=1 (commits réguliers)
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import MOTS from '../src/data/gemara-mots.json';
import { findWord, findInTexts, stripHtml, Match } from '../src/lib/hebrew';
import { TRACTATES, pagesOf, BAVLI_SEGMENT_RE } from '../src/data/tractates';
import {
  meaningPrompt, pageWordsPrompt, plausibleLength, readMeanings, readPageWords, verbatimIn, variants,
  masterId, pageWordId, preparedPath, Seg, MeaningItem,
} from '../src/lib/shared';
import type { WordEntry } from '../src/lib/words';
import type { Source } from '../src/lib/sefaria';

type MasterWord = { n: number; cat: string; he: string; fr: string; en: string };
const MASTER = MOTS as MasterWord[];
const MASTER_HE = MASTER.map((w) => w.he);

const OUT = process.env.OUT_DIR || 'public/data';
const SEFARIA = process.env.SEFARIA_BASE || 'https://www.sefaria.org';
const CLAUDE_KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const GOOGLE_KEY = (process.env.GOOGLE_TRANSLATE_KEY || '').trim();
const CLAUDE_URL = process.env.CLAUDE_URL || 'https://api.anthropic.com/v1/messages';
const GOOGLE_URL = process.env.GOOGLE_URL || 'https://translation.googleapis.com/language/translate/v2';
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const GAP_MS = Number(process.env.SEFARIA_GAP_MS || 1000);
const CONCURRENCY = Number(process.env.CLAUDE_CONCURRENCY || 3);
const DEADLINE = Date.now() + Number(process.env.MAX_MINUTES || 330) * 60_000;
const COMMIT = process.env.COMMIT === '1';
const MASTER_PER_PAGE = 12;

const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const timeLeft = () => Date.now() < DEADLINE;

// ---------- fichiers ----------
function readJSON<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(path.join(OUT, file), 'utf8')) as T;
  } catch {
    return fallback;
  }
}
function writeJSON(file: string, data: unknown) {
  const full = path.join(OUT, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, JSON.stringify(data));
}
function commit(msg: string) {
  if (!COMMIT) return;
  try {
    execSync(`git add ${OUT}`, { stdio: 'inherit' });
    execSync(`git diff --cached --quiet || git commit -m "${msg}"`, { stdio: 'inherit', shell: '/bin/bash' });
    execSync('git pull --rebase --quiet && git push --quiet', { stdio: 'inherit' });
  } catch (e) {
    log('commit impossible :', (e as Error).message);
  }
}

// ---------- Sefaria (une requête à la fois, pause entre deux) ----------
let lastCall = 0;
let chain: Promise<unknown> = Promise.resolve();
function sefaria<T>(url: string, init?: RequestInit): Promise<T> {
  const run = async () => {
    for (let attempt = 1; ; attempt++) {
      const wait = lastCall + GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      lastCall = Date.now();
      try {
        const res = await fetch(SEFARIA + url, { ...init, signal: AbortSignal.timeout(30_000) });
        if (res.ok) return (await res.json()) as T;
        if (res.status === 404 || attempt >= 4) throw new Error(`Sefaria ${res.status} ${url}`);
      } catch (e) {
        if (attempt >= 4) throw e;
      }
      await sleep(5000 * attempt);
    }
  };
  const p = chain.then(run, run) as Promise<T>;
  chain = p.catch(() => undefined);
  return p;
}

type V3 = { versions: { language: string; versionTitle: string; license?: string; text: unknown }[] };
const flat = (t: unknown): string[] =>
  t == null ? [] : typeof t === 'string' ? [t] : (t as unknown[]).flatMap((x) => (Array.isArray(x) ? (x as string[]) : [x as string]));

async function fetchBoth(ref: string) {
  const r = encodeURIComponent(ref.replace(/ /g, '_'));
  const he = (await sefaria<V3>(`/api/v3/texts/${r}?version=hebrew&return_format=strip_only_footnotes`)).versions.find((v) => v.language === 'he');
  const en = (await sefaria<V3>(`/api/v3/texts/${r}?version=english&return_format=strip_only_footnotes`)).versions.find((v) => v.language === 'en');
  if (!he || !en) throw new Error(`Texte incomplet pour ${ref}`);
  const source: Source = { heVersion: he.versionTitle, enVersion: en.versionTitle, enLicense: en.license ?? 'CC-BY-NC' };
  return { he: flat(he.text), en: flat(en.text), source };
}

type Page = { ref: string; segments: Seg[]; source: Source };
async function getPage(ref: string): Promise<Page> {
  const t = await fetchBoth(ref);
  const segments = t.he.map((h, i) => ({ ref: `${ref}:${i + 1}`, he: stripHtml(h), enHtml: t.en[i] ?? '', en: stripHtml(t.en[i] ?? '') }));
  return { ref, segments, source: t.source };
}

async function searchBavli(word: string): Promise<string[]> {
  for (const field of ['exact', 'naive_lemmatizer']) {
    const data = await sefaria<{ hits?: { hits?: { _source?: { ref?: string } }[] } }>('/api/search-wrapper', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: word, type: 'text', field, filters: ['Talmud/Bavli'], filter_fields: ['path'], size: 20, slop: 0 }),
    });
    const refs = [...new Set((data.hits?.hits ?? []).map((h) => h._source?.ref ?? '').filter((r) => BAVLI_SEGMENT_RE.test(r)))];
    if (refs.length) return refs;
  }
  return [];
}

// ---------- Claude (quelques appels en parallèle, nouvelles tentatives) ----------
let active = 0;
const queue: (() => void)[] = [];
async function claude(prompt: string, maxTokens: number): Promise<string> {
  if (active >= CONCURRENCY) await new Promise<void>((r) => queue.push(r));
  active++;
  try {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(CLAUDE_URL, {
        method: 'POST',
        headers: { 'x-api-key': CLAUDE_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
        signal: AbortSignal.timeout(180_000),
      }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }) as unknown as Response);
      if (res.ok) {
        const data = (await res.json()) as { content: { text?: string }[] };
        return data.content.map((c) => c.text ?? '').join('');
      }
      const body = await res.text().catch(() => '');
      if (attempt >= 5 || res.status === 400 || res.status === 401 || res.status === 403) {
        throw new Error(`Claude ${res.status} ${body.slice(0, 200)}`);
      }
      await sleep(10_000 * attempt);
    }
  } finally {
    active--;
    queue.shift()?.();
  }
}

// ---------- Google Translate ----------
const trCache = new Map<string, string>();
async function translate(texts: string[]): Promise<string[]> {
  const missing = [...new Set(texts.filter((t) => !trCache.has(t)))];
  for (let i = 0; i < missing.length; i += 100) {
    const chunk = missing.slice(i, i + 100);
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(`${GOOGLE_URL}?key=${encodeURIComponent(GOOGLE_KEY)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: chunk, source: 'en', target: 'fr', format: 'text' }),
      });
      if (res.ok) {
        const data = (await res.json()) as { data: { translations: { translatedText: string }[] } };
        chunk.forEach((t, k) => trCache.set(t, data.data.translations[k].translatedText));
        break;
      }
      if (attempt >= 4 || res.status === 400 || res.status === 403) throw new Error(`Google ${res.status} ${(await res.text()).slice(0, 200)}`);
      await sleep(5000 * attempt);
    }
  }
  return texts.map((t) => trCache.get(t)!);
}

// ---------- fiches ----------
type Draft = { id: string; kind: 'master' | 'page'; seg: Seg; match: Match; meaningEn: string; source: Source; acceptedFr: string[]; acceptedEn: string[] };

async function toEntries(drafts: Draft[]): Promise<WordEntry[]> {
  const fr = await translate(drafts.flatMap((d) => [d.meaningEn, d.seg.en]));
  return drafts.map((d, i) => ({
    id: d.id,
    kind: d.kind,
    he: d.seg.he.slice(d.match.start, d.match.end),
    ref: d.seg.ref,
    sentenceHe: d.seg.he,
    hlStart: d.match.start,
    hlEnd: d.match.end,
    sentenceEnHtml: d.seg.enHtml,
    sentenceEn: d.seg.en,
    meaningEn: d.meaningEn,
    meaningFr: fr[2 * i],
    sentenceFr: fr[2 * i + 1],
    acceptedFr: d.acceptedFr,
    acceptedEn: d.acceptedEn,
    source: d.source,
    v: 2,
  }));
}

/** Sens anglais exacts pour des mots de la liste, avec repli sur l'anglais de la liste s'il est mot pour mot dans Sefaria. */
async function masterMeanings(items: { w: MasterWord; seg: Seg; match: Match }[]): Promise<(string | null)[]> {
  if (!items.length) return [];
  const mi: MeaningItem[] = items.map((x) => ({ word: x.seg.he.slice(x.match.start, x.match.end), segment: x.seg, start: x.match.start, end: x.match.end }));
  let found: (string | null)[] = items.map(() => null);
  try {
    found = readMeanings(mi, await claude(meaningPrompt(mi), 2000));
  } catch (e) {
    log('sens non trouvés :', (e as Error).message);
  }
  return found.map((f, i) => {
    if (f) return f;
    const ar = items[i].seg.he.slice(items[i].match.start, items[i].match.end);
    return variants(items[i].w.en).map((h) => verbatimIn(items[i].seg.en, h, true)).find((v) => v && plausibleLength(ar, v)) ?? null;
  });
}

function masterDraft(w: MasterWord, seg: Seg, match: Match, meaningEn: string, source: Source): Draft {
  return { id: masterId(w.n), kind: 'master', seg, match, meaningEn, source, acceptedFr: variants(w.fr), acceptedEn: variants(w.en) };
}

// ---------- état ----------
type Index = { pages: string[]; updated: string };
const index = readJSON<Index>('index.json', { pages: [], updated: '' });
const master = readJSON<{ entries: Record<string, WordEntry> }>('master.json', { entries: {} });
const covered = new Set(Object.keys(master.entries).map(Number));
const fetched = new Map<string, Page>();

function saveIndex() {
  index.pages = [...new Set(index.pages)].sort();
  index.updated = new Date().toISOString();
  writeJSON('index.json', index);
}

async function preparePage(page: Page) {
  // mots de la liste présents sur la page : d'abord ceux qui n'ont encore aucune fiche
  const found: { w: MasterWord; seg: Seg; match: Match }[] = [];
  const texts = page.segments.map((seg) => seg.he);
  for (const w of MASTER) {
    const hit = findInTexts(texts, w.he); // d'abord le mot seul, sinon avec préfixe
    if (hit) found.push({ w, seg: page.segments[hit.index], match: hit.match });
  }
  found.sort((a, b) => Number(covered.has(a.w.n)) - Number(covered.has(b.w.n)) || a.w.n - b.w.n);
  const chosen = found.slice(0, MASTER_PER_PAGE);

  const [meanings, pwRaw] = await Promise.all([
    masterMeanings(chosen),
    claude(pageWordsPrompt(page.ref, page.segments, MASTER_HE), 6000),
  ]);
  const drafts: Draft[] = [];
  chosen.forEach((c, i) => {
    if (meanings[i]) drafts.push(masterDraft(c.w, c.seg, c.match, meanings[i]!, page.source));
  });
  for (const pw of readPageWords(page.segments, MASTER_HE, pwRaw)) {
    const seg = page.segments[pw.segIndex];
    const m = findWord(seg.he, pw.aramaic, false);
    if (m) drafts.push({ id: pageWordId(page.ref, pw.aramaic), kind: 'page', seg, match: m, meaningEn: pw.english, source: page.source, acceptedFr: [], acceptedEn: [] });
  }
  const entries = await toEntries(drafts);
  const masterEntries = entries.filter((e) => e.kind === 'master');
  // la première fiche trouvée pour un mot de la liste sert aussi de fiche générale
  for (const e of masterEntries) {
    const n = Number(e.id.slice(2));
    if (!master.entries[n]) {
      master.entries[n] = e;
      covered.add(n);
    }
  }
  const [tractate, daf] = splitRef(page.ref);
  writeJSON(preparedPath(tractate, daf), { ref: page.ref, source: page.source, master: masterEntries, page: entries.filter((e) => e.kind === 'page') });
  writeJSON('master.json', master);
  index.pages.push(page.ref);
  saveIndex();
  log(`${page.ref} : ${masterEntries.length} mots de la liste, ${entries.length - masterEntries.length} mots de la page`);
}

/**
 * Mise à jour des fiches de la liste déjà préparées (version 2) : surlignage exact du mot,
 * sens anglais de cette occurrence précise. Aucun appel à Sefaria ; la traduction de la phrase est gardée.
 */
async function upgradeMaster(entries: WordEntry[]): Promise<WordEntry[]> {
  const items: { w: MasterWord; seg: Seg; match: Match; e: WordEntry }[] = [];
  for (const e of entries) {
    const w = MASTER.find((x) => x.n === Number(e.id.slice(2)));
    if (!w) continue;
    const match = findWord(e.sentenceHe, w.he);
    if (!match) continue;
    items.push({ w, match, e, seg: { ref: e.ref, he: e.sentenceHe, enHtml: e.sentenceEnHtml, en: e.sentenceEn } });
  }
  const meanings = await masterMeanings(items);
  const kept = items.flatMap((x, i) => (meanings[i] ? [{ ...x, meaningEn: meanings[i]! }] : []));
  const fr = kept.length ? await translate(kept.map((x) => x.meaningEn)) : [];
  return kept.map((x, i) => ({
    ...x.e,
    he: x.seg.he.slice(x.match.start, x.match.end),
    hlStart: x.match.start,
    hlEnd: x.match.end,
    meaningEn: x.meaningEn,
    meaningFr: fr[i],
    v: 2,
  }));
}

async function upgradeAll() {
  const old = (e: WordEntry) => e.kind === 'master' && e.v !== 2;
  const refs = index.pages.filter((ref) => {
    const [t, d] = splitRef(ref);
    return readJSON<{ master?: WordEntry[] }>(preparedPath(t, d), {}).master?.some(old);
  });
  if (refs.length) log(`${refs.length} pages : mise à jour des mots de la liste (occurrence exacte)`);
  let done = 0;
  for (let i = 0; i < refs.length && timeLeft(); i += CONCURRENCY) {
    await Promise.all(
      refs.slice(i, i + CONCURRENCY).map(async (ref) => {
        const [t, d] = splitRef(ref);
        const file = readJSON<{ master: WordEntry[]; page: WordEntry[] }>(preparedPath(t, d), { master: [], page: [] });
        try {
          file.master = [...file.master.filter((e) => !old(e)), ...(await upgradeMaster(file.master.filter(old)))];
          writeJSON(preparedPath(t, d), file);
        } catch (e) {
          log(`${ref} : mise à jour impossible (${(e as Error).message})`);
        }
      }),
    );
    done += CONCURRENCY;
    if (done % 30 === 0) commit(`Mots de la liste mis à jour : ${done} pages`);
  }
  // fiches générales
  const stale = Object.values(master.entries).filter(old);
  for (let i = 0; i < stale.length && timeLeft(); i += 10) {
    const batch = stale.slice(i, i + 10);
    for (const e of batch) delete master.entries[Number(e.id.slice(2))];
    for (const e of await upgradeMaster(batch)) master.entries[Number(e.id.slice(2))] = e;
    writeJSON('master.json', master);
  }
  if (refs.length || stale.length) commit('Mots de la liste mis à jour (occurrence exacte)');
}

function splitRef(ref: string): [string, string] {
  const i = ref.lastIndexOf(' ');
  return [ref.slice(0, i), ref.slice(i + 1)];
}

function wantedPages(): string[] {
  const out: string[] = [];
  for (const item of (process.env.PAGES || 'Beitzah,Berakhot').split(',').map((s) => s.trim()).filter(Boolean)) {
    const [name, range] = item.split(':');
    const t = TRACTATES.find((x) => x.sefaria.toLowerCase() === name.trim().toLowerCase());
    if (!t) throw new Error(`Traité inconnu : ${name} (noms Sefaria, ex. Beitzah, Berakhot)`);
    let pages = pagesOf(t);
    if (range) {
      const [a, b] = range.split('-').map((s) => s.trim());
      const ia = pages.indexOf(a);
      const ib = pages.indexOf(b ?? a);
      if (ia < 0 || ib < 0) throw new Error(`Pages inconnues : ${item}`);
      pages = pages.slice(ia, ib + 1);
    }
    out.push(...pages.map((d) => `${t.sefaria} ${d}`));
  }
  return out;
}

async function main() {
  if (!CLAUDE_KEY || !GOOGLE_KEY) throw new Error('Il manque ANTHROPIC_API_KEY ou GOOGLE_TRANSLATE_KEY (secrets GitHub).');
  // Vérifie les deux clés avant de commencer : on s'arrête tout de suite si l'une est refusée.
  try {
    await claude('Réponds seulement : ok', 5);
  } catch (e) {
    throw new Error(`Clé Claude refusée : vérifiez le secret ANTHROPIC_API_KEY (et le modèle « ${MODEL} »). Détail : ${(e as Error).message}`);
  }
  try {
    await translate(['test']);
  } catch (e) {
    throw new Error(`Clé Google refusée : vérifiez le secret GOOGLE_TRANSLATE_KEY. Détail : ${(e as Error).message}`);
  }
  log('Clés Claude et Google vérifiées');
  await upgradeAll();
  // pages à faire : absentes, ou préparées sans aucun mot de la page (à refaire)
  const weak = (ref: string) => {
    const [t, d] = splitRef(ref);
    return readJSON<{ page?: unknown[] }>(preparedPath(t, d), {}).page?.length === 0;
  };
  const pages = wantedPages().filter((r) => !index.pages.includes(r) || weak(r));
  log(`${pages.length} pages à préparer (${index.pages.length} déjà prêtes)`);

  // 1. Pages : Sefaria une requête à la fois, Claude en parallèle
  const running = new Set<Promise<void>>();
  let done = 0;
  let failed = 0;
  for (const ref of pages) {
    if (!timeLeft()) break;
    while (running.size >= CONCURRENCY) await Promise.race(running);
    let page: Page;
    try {
      page = await getPage(ref);
    } catch (e) {
      log(`${ref} : page ignorée (${(e as Error).message})`);
      failed++;
      continue;
    }
    fetched.set(ref, page);
    const p = preparePage(page)
      .catch((e) => {
        log(`${ref} : échec (${(e as Error).message})`);
        failed++;
      })
      .then(() => {
        running.delete(p);
        if (++done % 10 === 0) commit(`Pages préparées : ${done}`);
      });
    running.add(p);
  }
  await Promise.all(running);
  commit('Pages préparées');

  // 2. Liste principale : les mots encore sans fiche (pages déjà chargées d'abord, sinon recherche Sefaria)
  const todo = MASTER.filter((w) => !master.entries[w.n]);
  log(`${todo.length} mots de la liste sans fiche`);
  for (let i = 0; i < todo.length && timeLeft(); i += 10) {
    const batch: { w: MasterWord; seg: Seg; match: Match; source: Source }[] = [];
    for (const w of todo.slice(i, i + 10)) {
      let hit: (typeof batch)[number] | null = null;
      for (const page of fetched.values()) {
        for (const seg of page.segments) {
          const m = findWord(seg.he, w.he);
          if (m && seg.en) {
            hit = { w, seg, match: m, source: page.source };
            break;
          }
        }
        if (hit) break;
      }
      if (!hit) {
        try {
          for (const ref of (await searchBavli(w.he)).slice(0, 3)) {
            const t = await fetchBoth(ref);
            const seg: Seg = { ref, he: stripHtml(t.he[0] ?? ''), enHtml: t.en[0] ?? '', en: stripHtml(t.en[0] ?? '') };
            const m = findWord(seg.he, w.he);
            if (m && seg.en) {
              hit = { w, seg, match: m, source: t.source };
              break;
            }
          }
        } catch (e) {
          log(`« ${w.he} » : recherche impossible (${(e as Error).message})`);
        }
      }
      if (hit) batch.push(hit);
      else log(`« ${w.he} » : aucune phrase trouvée`);
    }
    const meanings = await masterMeanings(batch);
    const drafts = batch.flatMap((b, k) => (meanings[k] ? [masterDraft(b.w, b.seg, b.match, meanings[k]!, b.source)] : []));
    for (const e of await toEntries(drafts)) master.entries[Number(e.id.slice(2))] = e;
    writeJSON('master.json', master);
  }
  saveIndex();
  commit('Liste principale préparée');
  log(`Terminé : ${index.pages.length} pages prêtes, ${Object.keys(master.entries).length}/200 mots de la liste, ${failed} échecs.`);
  if (!timeLeft()) log('Temps écoulé : relancez le workflow pour continuer là où il s’est arrêté.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
