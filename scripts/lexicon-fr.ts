// Core words: French for every meaning a learner can see (owner, 2026-12-15).
// Until now French was made only at review time, with a translation key on the reviewer's device; most reviews had
// none, so changed main meanings and kept meanings had no French. Here, for each Lexique word:
//   - the main meaning: new French when a reviewer changed it; otherwise the Lexique's French is CHECKED (not replaced);
//   - every alternate meaning (Sefaria same-passage and dictionary meanings), the rewordings (nuances), the meanings a
//     reviewer kept, and the notes learners see (ⓘ on a meaning);
//   1. translate (CLAUDE_MODEL): each meaning in French, short like a lexicon entry, read in ITS Gemara sentence
//      (Hebrew + English) so the French fits how the word is used there;
//   2. check (JUDGE1_MODEL): the same items with the French — "ok" or a better French and why.
//   New French = the check's version when it gives one. The Lexique's French is never replaced here: when the check
//   finds it does not fit, a proposal is written for the owner.
// Output: PRIVATE_DIR/results/lexicon-fr.json (merged into public/data/lexicon-fr.json by scripts/lexicon-fr-merge.ts).
// Env: ANTHROPIC_API_KEY, PRIVATE_DIR, CLAUDE_MODEL, JUDGE1_MODEL, FR_ONLY (word numbers "3,59" or empty = all).
// Same rule for daf terms: their French is made from their own daf sentence, then checked.
import fs from 'node:fs';
import path from 'node:path';
import LEX from '../src/data/lexique-500.json';
import SOURCES from '../public/data/lexicon-sources.json';
import LEXICON from '../public/data/lexicon.json';
import REVIEWS from '../public/data/lexicon-reviews.json';
import { stripHtml } from '../src/lib/hebrew';
import { cacheGet, cachePut, countStep, PRIVATE, stepCost } from './v4';
import { STYLE } from './fr-style';
import { additionWords, ADDITIONS, DRY_RUN, readJSON } from './wordlist';
// WORDLIST=additions (Handoff step 3, owner 17 Dec 2026): the same translate + check for the 178 proposed additions, from
// their own private results (results/additions: lexicon-sources.json, lexicon-info.json). They have no Lexique French, so
// their main meaning is translated (not checked). Output results/additions/lexicon-fr.json; nothing in public/data.
// FR_ONLY for the additions: "w001,w014". DRY_RUN=1: counts the items, no API call.

const KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const STRONG = process.env.JUDGE1_MODEL || 'claude-opus-5-5';
const RES = ADDITIONS ? path.join(PRIVATE, 'results', (process.env.RESULTS_SUB || 'additions').trim() || 'additions') : path.join(PRIVATE, 'results'); // RESULTS_SUB: see wordlist.ts
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const spent = () => Object.values(stepCost()).reduce((a, b) => a + b, 0);

async function ask(prompt: string, maxTokens: number, step: string, model: string): Promise<string> {
  const k = `${model}|${maxTokens}|${prompt}`;
  const hit = cacheGet<{ text: string }>('claude', k);
  if (hit) return countStep(step, model, true), hit.text;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
      signal: AbortSignal.timeout(300_000),
    }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }) as unknown as Response);
    if (res.ok) {
      const d = (await res.json()) as { content: { text?: string }[]; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number } };
      const text = d.content.map((c) => c.text ?? '').join('');
      countStep(step, model, false, d.usage?.input_tokens ?? 0, d.usage?.output_tokens ?? 0);
      if (d.stop_reason !== 'max_tokens') cachePut('claude', k, { text });
      return text;
    }
    const body = await res.text().catch(() => '');
    if (attempt >= 6 || [400, 401, 403, 404].includes(res.status)) throw new Error(`Claude ${res.status} ${body.slice(0, 200)}`);
    await sleep(10_000 * attempt);
  }
}
const jsonObj = <T,>(t: string): T | null => {
  const m = t.match(/\{[\s\S]*\}/);
  try {
    return m ? (JSON.parse(m[0]) as T) : null;
  } catch {
    return null;
  }
};
const plain = (s: string) => stripHtml(s ?? '').replace(/\s+/g, ' ').trim();
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

type LexW = { n: number | string; he: string; en: string; fr: string };
type Ctx = { ref?: string; he?: string; hlStart?: number; hlEnd?: number; enHtml?: string };
type Item = { key: string; kind: 'main' | 'main-check' | 'alt' | 'nuance' | 'note'; en: string; fr?: string; ctx?: Ctx; of?: string };
const WORDS: LexW[] = ADDITIONS ? additionWords(PRIVATE).map((w) => ({ n: w.n, he: w.he, en: w.en, fr: '' })) : ((LEX as unknown as { words?: LexW[] }).words ?? (LEX as unknown as LexW[]));
const SRC = ((ADDITIONS ? readJSON(path.join(RES, 'lexicon-sources.json'), { words: {} }) : SOURCES) as unknown as { words: Record<string, { other?: (Ctx & { text: string; note?: string })[]; same?: (Ctx & { text: string; note?: string })[] }> }).words;
const INFO = ((ADDITIONS ? readJSON(path.join(RES, 'lexicon-info.json'), { words: {} }) : LEXICON) as unknown as { words: Record<string, { contexts?: Ctx[]; nuances?: { text: string; ref?: string }[] }> }).words;
const REV = ((ADDITIONS ? { words: {} } : REVIEWS) as unknown as { words: Record<string, { status: string; meaning?: string; note?: string; mainNote?: string; extras?: (Ctx & { text: string; note?: string })[] }> }).words;

function items(w: LexW): Item[] {
  const r = REV[String(w.n)];
  const main = INFO[String(w.n)]?.contexts?.[0];
  const out: Item[] = [];
  if (r?.status === 'changed' && r.meaning) out.push({ key: 'main', kind: 'main', en: r.meaning, ctx: main });
  else if (!w.fr) out.push({ key: 'main', kind: 'main', en: w.en, ctx: main });
  else out.push({ key: 'main', kind: 'main-check', en: w.en, fr: w.fr, ctx: main });
  const mainEn = r?.status === 'changed' && r.meaning ? r.meaning : w.en;
  if (r?.mainNote) out.push({ key: 'note:main', kind: 'note', en: r.mainNote, of: mainEn });
  const seen = new Set<string>([mainEn]);
  const alt = (a: Ctx & { text: string; note?: string }) => {
    if (seen.has(a.text)) return;
    seen.add(a.text);
    out.push({ key: `alt:${a.text}`, kind: 'alt', en: a.text, ctx: a.ref && a.he ? a : undefined });
    if (a.note) out.push({ key: `note:${a.text}`, kind: 'note', en: a.note, of: a.text });
  };
  (r?.extras ?? []).forEach(alt);
  (SRC[String(w.n)]?.same ?? []).forEach(alt);
  (SRC[String(w.n)]?.other ?? []).forEach(alt);
  for (const x of INFO[String(w.n)]?.nuances ?? []) if (!seen.has(x.text)) seen.add(x.text), out.push({ key: `nuance:${x.text}`, kind: 'nuance', en: x.text });
  return out;
}

function ctxText(c?: Ctx) {
  if (!c?.he) return '(no sentence)';
  const he = c.hlStart != null && c.hlEnd != null ? `${c.he.slice(0, c.hlStart)}«${c.he.slice(c.hlStart, c.hlEnd)}»${c.he.slice(c.hlEnd)}` : c.he;
  return `${c.ref}: ${short(he, 500)}\n     English: ${short(plain(c.enHtml ?? ''), 600)}`;
}
const list = (w: LexW, its: Item[], withFr: (it: Item) => string | undefined) =>
  its.map((it, i) => {
    const what = it.kind === 'note' ? `NOTE shown to learners next to the meaning "${it.of}"` : it.kind === 'nuance' ? 'another wording of the main meaning' : it.kind.startsWith('main') ? 'MAIN meaning' : 'another meaning';
    const fr = withFr(it);
    return `[${i}] ${what}: "${it.en}"${it.kind !== 'note' && it.kind !== 'nuance' ? `\n     Sentence ${ctxText(it.ctx)}` : ''}${fr != null ? `\n     French: "${fr}"` : ''}`;
  }).join('\n');



async function one(w: LexW) {
  const its = items(w);
  const t = jsonObj<{ fr?: Record<string, string> }>(await ask(`Talmud vocabulary card. Word: ${w.he} (Lexique N° ${w.n}).
Translate the English in quotes of each item below into French (only that meaning or note, NOT the sentence), reading it in its Gemara sentence so the French fits how the word is used there. ${STYLE}

${list(w, its, () => undefined)}

Give one French for every item, numbered as below. JSON only: {"fr": {"0": "…", "1": "…"}}`, 3000, 'fr translate', MODEL));
  const draft = its.map((it, i) => (it.kind === 'main-check' ? it.fr : t?.fr?.[String(i)]) ?? '');
  const c = jsonObj<{ items?: Record<string, { ok?: boolean; fr?: string; why?: string }> }>(await ask(`You check the French of a Talmud vocabulary card. Word: ${w.he} (Lexique N° ${w.n}).
For each item: does the French render the English faithfully, as the word is used in its Gemara sentence? ${STYLE}
Answer ok=true if it is right (small style differences are fine). Otherwise ok=false, the better French and a short reason (in English).

${list(w, its, (it) => draft[its.indexOf(it)])}

JSON only: {"items": {"0": {"ok": true}, "1": {"ok": false, "fr": "…", "why": "…"}}}`, 2000, 'fr check', STRONG));
  return its.map((it, i) => {
    const v = c?.items?.[String(i)];
    const bad = v && v.ok === false && !!v.fr;
    if (it.kind === 'main-check') return { key: it.key, kind: it.kind, en: it.en, fr: it.fr, ok: !bad, proposal: bad ? v!.fr : undefined, why: bad ? v!.why : undefined, translated: t?.fr?.['0'] };
    return { key: it.key, kind: it.kind, en: it.en, fr: bad ? v!.fr : draft[i] || v?.fr || '', corrected: bad ? { from: draft[i], why: v!.why } : undefined, checked: !!v };
  });
}

async function run() {
  const raw = (process.env.FR_ONLY || '').split(',').map((x) => x.trim()).filter(Boolean);
  const only = ADDITIONS ? raw.map((x) => `add:${x.replace(/^add:/, '')}`) : raw.map(Number).filter((x) => Number.isFinite(x) && x > 0);
  const words = WORDS.filter((w) => !only.length || (only as (string | number)[]).includes(w.n));
  if (DRY_RUN) {
    const its = words.map((w) => items(w));
    const chars = words.reduce((s, w, i) => s + list(w, its[i], () => undefined).length, 0);
    // two calls per word (translate, check); ≈2.5 characters per token; Sonnet + Opus list prices
    const est = (chars / 2.5) * (3 + 5) / 1e6 * 2 + its.flat().length * 60 * (15 + 25) / 1e6;
    log(`DRY RUN (${ADDITIONS ? 'additions' : 'Core'}): ${words.length} words, ${its.flat().length} items to translate and check · estimated $${est.toFixed(2)}`);
    return;
  }
  if (!KEY) throw new Error('ANTHROPIC_API_KEY missing');
  const file = path.join(RES, 'lexicon-fr.json');
  const done: Record<string, unknown> = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  log(`${words.length} words`);
  const PAR = 6;
  for (let i = 0; i < words.length; i += PAR) {
    const part = words.slice(i, i + PAR);
    const res = await Promise.all(part.map((w) => one(w).catch((e) => (log(w.n, 'error', String(e).slice(0, 200)), null))));
    part.forEach((w, j) => { if (res[j]) done[w.n] = res[j]; });
    fs.writeFileSync(file, JSON.stringify(done, null, 1));
    log(`${Math.min(i + PAR, words.length)}/${words.length} · $${spent().toFixed(2)}`);
  }
  fs.writeFileSync(path.join(RES, 'lexicon-fr-cost.json'), JSON.stringify(stepCost(), null, 1));
}
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
