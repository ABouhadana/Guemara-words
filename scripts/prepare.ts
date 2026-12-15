// Préparation à l'avance des pages et de la liste principale (exécuté sur GitHub Actions).
// Tout vient de Sefaria ; Claude ne fait que choisir des passages, vérifiés mot pour mot ;
// le français vient de Google Translate. Résultat : public/data/*.json, servi avec l'app.
//
// Variables : ANTHROPIC_API_KEY, GOOGLE_TRANSLATE_KEY (obligatoires)
//             PAGES (ex. « Beitzah,Berakhot » ou « Beitzah:14a-20b »), CLAUDE_MODEL,
//             MAX_MINUTES (durée max, puis on s'arrête proprement), COMMIT=1 (commits réguliers)
// A page range (« Beitzah:12b-13b ») is always rebuilt; a whole tractate rebuilds only the pages not yet
// prepared with the current rules (key terms by sugya, ranked: TERMS_VERSION).
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import MOTS from '../src/data/gemara-mots.json';
import { findWord, findInTexts, normWord, stripHtml, Match } from '../src/lib/hebrew';
import { TRACTATES, pagesOf, BAVLI_SEGMENT_RE } from '../src/data/tractates';
import {
  buildEntries, Deps, Item, pageWordsPrompt, readPageWords, termKey, variants, masterId, pageWordId, preparedPath, Seg,
} from '../src/lib/shared';
import { commentaryTag, Corpus, countTalmud, countTractate, EXPORT_HE_VERSION, exportDaf, loadCorpus, loadOccurrences, Occurrences } from './corpus';
import { makeReview, Report, Stats } from './check';
import { Aligner, buildAligner } from './aligner';
import type { WordEntry } from '../src/lib/words';
import type { Source } from '../src/lib/sefaria';
import { V4, cacheGet, cachePut, countStep, steps, stepCost, termsPrompt, readTerms, shadowed, v4Page, loadSenses, coreNOf } from './v4';
import { coreLexique } from './core-reviewed';
import { jastrow as jastrowOf, steinsaltz as steinsaltzOf } from './check';

type MasterWord = { n: number; cat: string; he: string; fr: string; en: string; forms?: string[]; frs?: string[] };
// Core words on a daf (owner, 2026-12-15): in method v4 the reviewed Lexique 500 (approved meanings, their French, the
// Gemara's forms), not the old 200-word list. CORE_LIST=mots keeps the old list.
const CORE_LEXIQUE = V4 && process.env.CORE_LIST !== 'mots';
const MASTER: MasterWord[] = CORE_LEXIQUE
  ? Object.values(coreLexique()).filter((w) => w.approved).map((w) => ({ n: w.n, cat: 'core', he: w.forms[0], forms: w.forms, en: w.senses.map((x) => x.gloss).join('; '), fr: w.fr, frs: w.senses.map((x) => x.fr).filter(Boolean) }))
  : (MOTS as MasterWord[]);
const MASTER_HE = MASTER.flatMap((w) => w.forms ?? [w.he]);
const coreId = (n: number) => (CORE_LEXIQUE ? `lx:${n}` : masterId(n));

const OUT = process.env.OUT_DIR || 'public/data';
const SEFARIA = process.env.SEFARIA_BASE || 'https://www.sefaria.org';
const CLAUDE_KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const GOOGLE_KEY = (process.env.GOOGLE_TRANSLATE_KEY || '').trim();
const CLAUDE_URL = process.env.CLAUDE_URL || 'https://api.anthropic.com/v1/messages';
const GOOGLE_URL = process.env.GOOGLE_URL || 'https://translation.googleapis.com/language/translate/v2';
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
let CHECK_MODEL = process.env.CHECK_MODEL || MODEL; // meanings at other places (same careful model: accuracy first)
const CHECK = process.env.CHECK !== '0'; // check each meaning against other places and Jastrow
const GAP_MS = Number(process.env.SEFARIA_GAP_MS || 1000);
const CONCURRENCY = Number(process.env.CLAUDE_CONCURRENCY || 3);
const DEADLINE = Date.now() + Number(process.env.MAX_MINUTES || 330) * 60_000;
const COMMIT = process.env.COMMIT === '1';
const MASTER_PER_PAGE = 12;
const TERMS_VERSION = 3; // 3 = meanings found word by word, checked against other places (and Jastrow)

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
  const key = url + (init?.body ? `|${String(init.body)}` : '');
  if (V4) {
    const hit = cacheGet<T>('sefaria', key);
    if (hit !== undefined) return Promise.resolve(hit);
  }
  const run = async () => {
    for (let attempt = 1; ; attempt++) {
      const wait = lastCall + GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      lastCall = Date.now();
      try {
        const res = await fetch(SEFARIA + url, { ...init, signal: AbortSignal.timeout(30_000) });
        if (res.ok) {
          const data = (await res.json()) as T;
          if (V4) cachePut('sefaria', key, data);
          return data;
        }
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
const textSource = { exported: 0, api: 0 };

/**
 * Safety check, once per tractate: the first page is also fetched from the API and compared with the export
 * (same daf, same text). If they differ, the export is not used for that tractate.
 */
const exportChecked = new Map<string, Promise<boolean>>();
function exportOk(tractate: string, ref: string): Promise<boolean> {
  let p = exportChecked.get(tractate);
  if (!p) {
    p = (async () => {
      const he = await exportDaf(tractate, splitRef(ref)[1]);
      if (!he) return false;
      const api = (await fetchBoth(ref)).he;
      const same = api.length === he.length && api.every((h, i) => normWord(stripHtml(h)) === normWord(stripHtml(he[i])));
      log(`${tractate} : Sefaria export ${same ? 'matches' : 'does NOT match'} the API text (checked on ${ref})`);
      return same;
    })().catch(() => false);
    exportChecked.set(tractate, p);
  }
  return p;
}

/**
 * A page: the Aramaic from Sefaria's export when it lines up segment by segment with the English
 * (one API call instead of two); otherwise both from the API, as before.
 */
async function getPage(ref: string): Promise<Page> {
  const [tractate, daf] = splitRef(ref);
  const he = (await exportOk(tractate, ref)) ? await exportDaf(tractate, daf) : null;
  if (he) {
    const r = encodeURIComponent(ref.replace(/ /g, '_'));
    const en = (await sefaria<V3>(`/api/v3/texts/${r}?version=english&return_format=strip_only_footnotes`)).versions.find((v) => v.language === 'en');
    const enT = flat(en?.text);
    if (en && enT.length === he.length) {
      textSource.exported++;
      const source: Source = { heVersion: EXPORT_HE_VERSION, enVersion: en.versionTitle, enLicense: en.license ?? 'CC-BY-NC' };
      return { ref, source, segments: he.map((h, i) => ({ ref: `${ref}:${i + 1}`, he: stripHtml(h), enHtml: enT[i] ?? '', en: stripHtml(enT[i] ?? '') })) };
    }
    log(`${ref} : export and English do not line up (${he.length} vs ${enT.length} segments), using the API`);
  }
  textSource.api++;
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
async function claude(prompt: string, maxTokens: number, model = MODEL, meta?: { stop?: string; step?: string }): Promise<string> {
  const step = meta?.step ?? 'other';
  const ckey = `${model}|${maxTokens}|${prompt}`;
  if (V4) {
    const hit = cacheGet<{ text: string; stop?: string }>('claude', ckey);
    if (hit) {
      countStep(step, model, true);
      if (meta) meta.stop = hit.stop;
      return hit.text;
    }
  }
  if (active >= CONCURRENCY) await new Promise<void>((r) => queue.push(r));
  active++;
  try {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(CLAUDE_URL, {
        method: 'POST',
        headers: { 'x-api-key': CLAUDE_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
        signal: AbortSignal.timeout(180_000),
      }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }) as unknown as Response);
      if (res.ok) {
        const data = (await res.json()) as { content: { text?: string }[]; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number } };
        if (meta) meta.stop = data.stop_reason;
        const u = (report.tokens[model] ??= { calls: 0, input: 0, output: 0 });
        u.calls++;
        u.input += data.usage?.input_tokens ?? 0;
        u.output += data.usage?.output_tokens ?? 0;
        if (data.stop_reason === 'max_tokens') {
          report.cut = (report.cut ?? 0) + 1;
          log(`Claude reply cut at ${maxTokens} tokens (${model})`);
        }
        const text = data.content.map((c) => c.text ?? '').join('');
        if (V4) {
          countStep(step, model, false, data.usage?.input_tokens ?? 0, data.usage?.output_tokens ?? 0);
          if (data.stop_reason !== 'max_tokens') cachePut('claude', ckey, { text, stop: data.stop_reason });
        }
        return text;
      }
      const body = await res.text().catch(() => '');
      if (attempt >= 5 || res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404) {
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

/** Traduction en gardant les balises <b> et <mark>. */
const trhCache = new Map<string, string>();
async function translateHtml(htmls: string[]): Promise<string[]> {
  const missing = [...new Set(htmls.filter((t) => !trhCache.has(t)))];
  for (let i = 0; i < missing.length; i += 50) {
    const chunk = missing.slice(i, i + 50);
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(`${GOOGLE_URL}?key=${encodeURIComponent(GOOGLE_KEY)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: chunk, source: 'en', target: 'fr', format: 'html' }),
      });
      if (res.ok) {
        const data = (await res.json()) as { data: { translations: { translatedText: string }[] } };
        chunk.forEach((t, k) => trhCache.set(t, data.data.translations[k].translatedText));
        break;
      }
      if (attempt >= 4 || res.status === 400 || res.status === 403) throw new Error(`Google ${res.status} ${(await res.text()).slice(0, 200)}`);
      await sleep(5000 * attempt);
    }
  }
  return htmls.map((t) => trhCache.get(t)!);
}

const deps: Deps = V4
  ? { ask: (p, n) => claude(p, n, MODEL, { step: 'meaning-literal' }), tr: async (t) => t.map(() => ''), trHtml: async (t) => t.map(() => ''), log: (m) => log(m), keepAll: true } // French comes last, after validation
  : { ask: (p, n) => claude(p, n), tr: translate, trHtml: translateHtml, log: (m) => log(m) };
const sefCtx = { sefaria: <T,>(url: string) => sefaria<T>(url) } as unknown as Parameters<typeof jastrowOf>[0];
const senses = V4 ? loadSenses() : {};

// what happened in this run, for diagnosis
type PageReport = { termsProposed?: number; termsKept: number; dropped: Record<string, number>; reply?: string; notOnPage: number; cards: number; noMeaning: string[] };
const report: Report & { date: string; pages: Record<string, PageReport>; cut?: number; tokens: Record<string, { calls: number; input: number; output: number }> } = { date: new Date().toISOString(), pages: {}, places: {}, decisions: {}, tokens: {} };
const saveReport = () => writeJSON('report.json', V4 ? { ...report, steps, cost: stepCost() } : report);

// meanings at other places of the Talmud, per term (kept between runs)
const checks = readJSON<Record<string, Stats>>('checks.json', {});
let occurrences: Occurrences | null = null;
let aligner: Aligner | null = null;
function enableCheck() {
  deps.review = makeReview({
    ask: (p, n) => claude(p, n),
    askCheap: (p, n) => claude(p, n, CHECK_MODEL),
    sefaria: <T,>(url: string) => sefaria<T>(url),
    occ: occurrences,
    stats: checks,
    log: (m) => log(m),
    report,
    aligner,
  });
}

// ---------- the owner's reviews carry over to a rebuilt card (owner, 2026-12-15) ----------
// A card the owner already reviewed keeps his meaning: "right" → the meaning he confirmed; "close"/"wrong" → his own
// meaning. Its French is then made from that meaning (scripts/daf-fr.ts). Core words on a daf get their meanings from
// the reviewed Lexique (core-senses-lexique.json), so they need nothing here.
type Rev = { verdict: string; meaning?: string; checked: string; extras?: unknown[]; mainFr?: string };
const REVIEWED = ((): Record<string, Rev> => {
  try {
    return (JSON.parse(fs.readFileSync(path.join('public', 'data', 'corrections.json'), 'utf8')) as { cards?: Record<string, Rev> }).cards ?? {};
  } catch {
    return {};
  }
})();
function applyReview(e: WordEntry): WordEntry {
  const r = REVIEWED[`${e.id}@${e.ref}`];
  if (!r || r.verdict === 'draft') return e;
  const meaning = r.verdict === 'right' ? r.checked : r.meaning;
  if (!meaning) return e;
  const x = e as WordEntry & { status?: string; why?: string };
  return { ...x, meaningEn: meaning, acceptedEn: variants(meaning), status: 'reviewed', why: `owner's review (${r.verdict})`, ...(r.mainFr ? { meaningFr: r.mainFr, acceptedFr: variants(r.mainFr) } : {}) } as WordEntry;
}

// ---------- fiches ----------
function masterItem(w: MasterWord, seg: Seg, match: Match, source: Source): Item {
  return { id: coreId(w.n), kind: 'master', seg, match, source, hint: variants(w.en), hintIsLexicon: true, acceptedFr: [...new Set([...variants(w.fr), ...(w.frs ?? []).flatMap(variants)])], acceptedEn: variants(w.en) };
}

// ---------- état ----------
type Index = { pages: string[]; updated: string };
const index = readJSON<Index>('index.json', { pages: [], updated: '' });
const MASTER_FILE = CORE_LEXIQUE ? 'master-lexique.json' : 'master.json';
const master = readJSON<{ entries: Record<string, WordEntry> }>(MASTER_FILE, { entries: {} });
const covered = new Set(Object.keys(master.entries).map(Number));
const fetched = new Map<string, Page>();

function saveIndex() {
  index.pages = [...new Set(index.pages)].sort();
  index.updated = new Date().toISOString();
  writeJSON('index.json', index);
}

let corpus: Corpus | null = null;

async function preparePage(page: Page) {
  // mots de la liste présents sur la page : d'abord ceux qui n'ont encore aucune fiche
  const found: { w: MasterWord; seg: Seg; match: Match }[] = [];
  const texts = page.segments.map((seg) => seg.he);
  for (const w of MASTER) {
    let hit: ReturnType<typeof findInTexts> = null;
    for (const f of w.forms ?? [w.he]) if ((hit = findInTexts(texts, f))) break; // the word alone, else with a prefix; every known form
    if (hit) found.push({ w, seg: page.segments[hit.index], match: hit.match });
  }
  if (V4) {
    const occ = found.map((f) => ({ he: f.seg.he, m: f.match, word: f.w.he }));
    for (let k = found.length - 1; k >= 0; k--) if (shadowed(found[k].seg.he, found[k].match, found[k].w.he, occ)) found.splice(k, 1);
  }
  found.sort((a, b) => Number(covered.has(a.w.n)) - Number(covered.has(b.w.n)) || a.w.n - b.w.n);
  const chosen = found.slice(0, MASTER_PER_PAGE);

  // key terms of the daf, sugya by sugya, with their importance level
  const why: Record<string, number> = {};
  const reply: { stop?: string; step?: string } = {};
  const terms = V4
    ? readTerms(page.segments, MASTER_HE, await claude(termsPrompt(page.ref, page.segments, MASTER_HE), 16000, MODEL, Object.assign(reply, { step: 'terms' })), why)
    : readPageWords(page.segments, MASTER_HE, await claude(pageWordsPrompt(page.ref, page.segments, MASTER_HE), 16000, MODEL, reply), why);
  const pr: PageReport = { termsProposed: why.proposed, termsKept: terms.length, dropped: why, reply: reply.stop, notOnPage: 0, cards: 0, noMeaning: [] };
  delete why.proposed;
  report.pages[page.ref] = pr;
  const items: Item[] = chosen.map((c) => masterItem(c.w, c.seg, c.match, page.source));
  const meta = new Map<string, (typeof terms)[number] & { order: number }>();
  terms.forEach((pw, order) => {
    const seg = page.segments[pw.segIndex];
    const m = findWord(seg.he, pw.aramaic, false);
    if (!m) return void pr.notOnPage++;
    const id = pageWordId(page.ref, pw.aramaic);
    meta.set(id, { ...pw, order });
    items.push({ id, kind: 'page', seg, match: m, source: page.source, hint: [pw.english], hintIsLexicon: false, acceptedFr: [], acceptedEn: [] });
  });
  let entries = await buildEntries(items, deps);
  if (V4) {
    entries = await v4Page(page.ref, entries, {
      ask: (p, n, model, step) => claude(p, n, model ?? MODEL, { step }),
      heb: (ref) => steinsaltzOf(sefCtx, ref),
      jas: (term, ref) => jastrowOf(sefCtx, term, ref),
      senses,
      log: (m) => log(m),
    });
  }
  if (V4) entries = entries.map(applyReview);
  pr.cards = entries.length;
  pr.noMeaning = items.filter((x) => !entries.some((e) => e.id === x.id)).map((x) => x.seg.he.slice(x.match.start, x.match.end));
  const masterEntries = entries.filter((e) => e.kind === 'master');
  // la première fiche trouvée pour un mot de la liste sert aussi de fiche générale
  // (a core card made with older rules is replaced by the new one)
  for (const e of masterEntries) {
    const n = coreNOf(e.id);
    if (!master.entries[n] || (master.entries[n].v ?? 0) < 4) {
      master.entries[n] = e;
      covered.add(n);
    }
  }
  const [tractate, daf] = splitRef(page.ref);
  // rank: importance level, then frequency in the tractate, then in the whole Talmud, then Claude's order
  const pageEntries = entries
    .filter((e) => e.kind === 'page')
    .map((e) => {
      const m = meta.get(e.id)!;
      const aramaic = e.he;
      return {
        ...e,
        level: m.level,
        sugya: m.sugya,
        topic: m.topic,
        role: m.role,
        lang: m.lang,
        key: termKey(aramaic),
        countTractate: corpus ? countTractate(corpus, tractate, aramaic) : undefined,
        countTalmud: corpus ? countTalmud(corpus, aramaic) : undefined,
        order: m.order,
      };
    })
    .sort((a, b) => (a.level ?? 3) - (b.level ?? 3) || (b.countTractate ?? 0) - (a.countTractate ?? 0) || (b.countTalmud ?? 0) - (a.countTalmud ?? 0) || a.order - b.order)
    .map(({ order, ...e }, k) => ({ ...e, rank: k + 1 }));
  writeJSON(preparedPath(tractate, daf), { ref: page.ref, source: page.source, terms: TERMS_VERSION, master: masterEntries, page: pageEntries });
  writeJSON(MASTER_FILE, master);
  if (deps.review) writeJSON('checks.json', checks);
  saveReport();
  index.pages.push(page.ref);
  saveIndex();
  const lv = (n: number) => pageEntries.filter((e) => e.level === n).length;
  log(`${page.ref} : ${masterEntries.length} mots de la liste, ${pageEntries.length} termes (niveau 1 : ${lv(1)}, 2 : ${lv(2)}, 3 : ${lv(3)})`);
}

/** Reconstruit une fiche ancienne (avant la version 3) à partir de sa propre section de Sefaria (aucun appel à Sefaria). */
function itemFromEntry(e: WordEntry): Item | null {
  const seg: Seg = { ref: e.ref, he: e.sentenceHe, enHtml: e.sentenceEnHtml, en: e.sentenceEn };
  if (e.kind === 'master') {
    const w = MASTER.find((x) => x.n === coreNOf(e.id));
    const match = w && (w.forms ?? [w.he]).map((f) => findWord(e.sentenceHe, f)).find(Boolean);
    return w && match ? masterItem(w, seg, match, e.source) : null;
  }
  return { id: e.id, kind: 'page', seg, match: { start: e.hlStart, end: e.hlEnd }, source: e.source, hint: [e.meaningEn], hintIsLexicon: false, acceptedFr: [], acceptedEn: [] };
}

/** Met à jour les fiches générales des mots de la liste (pages : refaites entièrement, voir main). */
async function upgradeAll() {
  const old = (e: WordEntry) => (e.v ?? 0) < 4;
  // fiches générales des mots de la liste
  const stale = Object.values(master.entries).filter(old);
  for (let i = 0; i < stale.length && timeLeft(); i += 30) {
    const batch = stale.slice(i, i + 30);
    for (const e of batch) delete master.entries[coreNOf(e.id)];
    for (const e of await buildEntries(batch.map(itemFromEntry).filter((x): x is Item => !!x), deps)) master.entries[coreNOf(e.id)] = e;
    writeJSON('master.json', master);
  }
  if (stale.length) commit('Fiches générales mises à jour (phrase courte, traductions liées)');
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
  if (!CLAUDE_KEY || (!GOOGLE_KEY && !V4)) throw new Error('Il manque ANTHROPIC_API_KEY ou GOOGLE_TRANSLATE_KEY (secrets GitHub).');
  // Vérifie les deux clés avant de commencer : on s'arrête tout de suite si l'une est refusée.
  try {
    await claude('Réponds seulement : ok', 5);
  } catch (e) {
    throw new Error(`Clé Claude refusée : vérifiez le secret ANTHROPIC_API_KEY (et le modèle « ${MODEL} »). Détail : ${(e as Error).message}`);
  }
  if (!V4) try {
    await translate(['test']);
  } catch (e) {
    throw new Error(`Clé Google refusée : vérifiez le secret GOOGLE_TRANSLATE_KEY. Détail : ${(e as Error).message}`);
  }
  log('Clés Claude et Google vérifiées');
  try {
    corpus = await loadCorpus(log);
  } catch (e) {
    log(`Sefaria export unavailable, terms ranked without counts (${(e as Error).message})`);
  }
  if (corpus) {
    // Rashi/Tosafot labels of the core words, counted
    const tags: Record<string, ReturnType<typeof commentaryTag>> = {};
    for (const w of MASTER) tags[w.n] = commentaryTag(corpus, w.he);
    writeJSON('tags.json', tags);
    log(`Rashi/Tosafot labels: ${Object.values(tags).filter((t) => t.src).length} commentary words among the 200`);
  }
  if (CHECK) {
    try {
      await claude('Réponds seulement : ok', 5, CHECK_MODEL);
    } catch (e) {
      log(`Model ${CHECK_MODEL} refused (${(e as Error).message.slice(0, 80)}): other places are checked with ${MODEL}`);
      CHECK_MODEL = MODEL;
    }
    try {
      occurrences = await loadOccurrences(log);
      try {
        aligner = buildAligner(occurrences, log);
        (report as unknown as { aligner: Aligner['stats'] }).aligner = aligner.stats;
      } catch (e) {
        log(`Statistical aligner unavailable (${(e as Error).message})`);
      }
      enableCheck();
      log(`Meanings checked against up to 20 other places (${CHECK_MODEL}), Jastrow's dictionary and Steinsaltz's Hebrew when in doubt`);
    } catch (e) {
      log(`Check against other places unavailable (${(e as Error).message})`);
    }
  }
  const explicit = (process.env.PAGES || '').includes(':');
  if (!explicit) await upgradeAll();
  // pages à faire : celles demandées par plage, sinon absentes ou préparées avec d'anciennes règles
  const current = (ref: string) => {
    const [t, d] = splitRef(ref);
    const f = readJSON<{ terms?: number; page?: unknown[] }>(preparedPath(t, d), {});
    return f.terms === TERMS_VERSION && (f.page?.length ?? 0) > 0;
  };
  const pages = wantedPages().filter((r) => explicit || !index.pages.includes(r) || !current(r));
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
  const todo = V4 ? [] : MASTER.filter((w) => !master.entries[w.n]);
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
    for (const e of await buildEntries(batch.map((b) => masterItem(b.w, b.seg, b.match, b.source)), deps)) master.entries[coreNOf(e.id)] = e;
    writeJSON('master.json', master);
  }
  saveIndex();
  saveReport();
  commit('Liste principale préparée');
  log(`Aramaic text: ${textSource.exported} pages from the Sefaria export, ${textSource.api} from the API`);
  log(`Terminé : ${index.pages.length} pages prêtes, ${Object.keys(master.entries).length}/200 mots de la liste, ${failed} échecs.`);
  if (!timeLeft()) log('Temps écoulé : relancez le workflow pour continuer là où il s’est arrêté.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
