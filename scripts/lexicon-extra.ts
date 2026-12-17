// Small paid runs after the Core comparison (owner, 2026-12-13; cap $20 for the night):
//   STAGE=jastrow  — Jastrow for the Core words that have no dictionary (neither Jastrow nor Frank): other spellings
//                    (without a ו/ד/ה/ל/ב/כ/מ/ש prefix, full/defective spelling, each word of an expression), then the
//                    same rule as the comparison: two models, blind, must both say "same" (uncertain stays out).
//   STAGE=context  — an automatic check of ~50 "· context" badges (a source gives the meaning only in its
//                    explanation): does the explanation really give this meaning here? yes / partly / no.
// Env: ANTHROPIC_API_KEY, PRIVATE_DIR, CLAUDE_MODEL, JUDGE1_MODEL, STAGE. Results in PRIVATE_DIR/results.
// WORDLIST=additions (scripts/wordlist.ts): the proposed additions, from and to PRIVATE_DIR/results/additions (their
//   lexicon-info.json, lexicon-sources.json, lexicon-evidence.json); cap CAP_USD (default $130 for the additions, shared
//   with the run's other scripts through SPEND_FILE). DRY_RUN=1: no API call, prints the words and an estimated cost.
import fs from 'node:fs';
import path from 'node:path';
import LEX from '../src/data/lexique-500.json';
import INFO from '../public/data/lexicon.json';
import SOURCES from '../public/data/lexicon-sources.json';
import EVIDENCE from '../public/data/lexicon-evidence.json';
import { normWord, stripHtml } from '../src/lib/hebrew';
import { markOccurrence, shortPhrase } from '../src/lib/shared';
import type { LexContext } from '../src/lib/lexicon';
import { cacheGet, cachePut, countStep, PRIVATE, stepCost } from './v4';
import { additionWords, ADDITIONS, DRY_RUN, readJSON, resultsDir, saveSpend, spentEarlier } from './wordlist';

const KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const STRONG = process.env.JUDGE1_MODEL || 'claude-opus-5-5';
const STAGE = process.env.STAGE || 'jastrow';
const CAP = Number(process.env.CAP_USD || (ADDITIONS ? '130' : '8')); // stop a stage before it spends more than this
const RES = resultsDir(PRIVATE); // PRIVATE_DIR/results (Core) or PRIVATE_DIR/results/additions
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const spent = () => Object.values(stepCost()).reduce((a, b) => a + b, 0);

type Word = { n: number | string; he: string; en: string; search?: string };
// the list and its data: the Core (as before) or the additions (private files, scripts/wordlist.ts)
const LEXW: Word[] = ADDITIONS ? additionWords(PRIVATE) : (LEX as { words: Word[] }).words;
const INFOW = ADDITIONS ? readJSON<{ words: Record<string, unknown> }>(path.join(RES, 'lexicon-info.json'), { words: {} }) : INFO;
const SOURCESW = ADDITIONS ? readJSON<{ words: Record<string, unknown> }>(path.join(RES, 'lexicon-sources.json'), { words: {} }) : SOURCES;
const EVIDENCEW = ADDITIONS ? readJSON<{ words: Record<string, unknown> }>(path.join(RES, 'lexicon-evidence.json'), { words: {} }) : EVIDENCE;
type Ctx = LexContext;

async function ask(prompt: string, maxTokens: number, step: string, model: string): Promise<string> {
  const k = `${model}|${maxTokens}|${prompt}`;
  const hit = cacheGet<{ text: string }>('claude', k);
  if (hit) return countStep(step, model, true), hit.text;
  if (DRY_RUN) throw new Error('DRY_RUN: no API call');
  if (spent() + (ADDITIONS ? spentEarlier : 0) > CAP) throw new Error(`cap of $${CAP} reached`);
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
    if (attempt >= 5 || [400, 401, 403, 404].includes(res.status)) throw new Error(`Claude ${res.status} ${body.slice(0, 200)}`);
    await sleep(10_000 * attempt);
  }
}
let last = 0;
async function sefaria<T>(url: string): Promise<T | null> {
  const hit = cacheGet<T>('sefaria', url);
  if (hit !== undefined) return hit;
  for (let attempt = 1; attempt <= 6; attempt++) {
    const w = last + 1200 - Date.now();
    if (w > 0) await sleep(w);
    last = Date.now();
    try {
      const res = await fetch('https://www.sefaria.org' + url, { signal: AbortSignal.timeout(30_000) });
      if (res.ok) {
        const d = (await res.json()) as T;
        cachePut('sefaria', url, d);
        return d;
      }
      if (res.status === 404) return null;
    } catch {
      /* retry */
    }
    await sleep(5000 * attempt);
  }
  return null;
}
const jsonArr = <T,>(t: string): T[] => {
  const m = t.match(/\[[\s\S]*\]/);
  try {
    return m ? (JSON.parse(m[0]) as T[]) : [];
  } catch {
    return [];
  }
};
const phrase = (c: Ctx) => {
  const p = shortPhrase(c.he, c.hlStart, c.hlEnd, 6, 18);
  return markOccurrence(c.he.slice(p.start, p.end), c.hlStart - p.start, c.hlEnd - p.start);
};
const amudOf = (ref: string) => {
  const m = ref.match(/^(.*) (\d+)([ab])(?::\d+)?$/);
  return m ? { tractate: m[1], daf: `${m[2]}${m[3]}` } : null;
};

// ---------- Jastrow ----------
type JEntry = { headword: string; senses: { n: number; text: string; cites: string[] }[] };
function parseJastrow(e: { headword?: string; content?: unknown }): JEntry {
  const senses: JEntry['senses'] = [];
  const walk = (x: unknown) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') {
      const o = x as Record<string, unknown>;
      if (typeof o.definition === 'string') {
        const cites = [...o.definition.matchAll(/data-ref="([^"]+)"/g)].map((m) => m[1]).filter((r) => !r.startsWith('Jastrow'));
        senses.push({ n: senses.length + 1, text: stripHtml(o.definition).replace(/\s+/g, ' ').trim().slice(0, 600), cites });
      }
      for (const [k, v] of Object.entries(o)) if (k !== 'definition') walk(v);
    }
  };
  walk(e.content);
  return { headword: e.headword ?? '', senses };
}

/** Other spellings to look up: without a one-letter prefix, full/defective spelling, each word of an expression. */
function spellings(term: string): string[] {
  const base = normWord(term).replace(/[?!.,:;]/g, '').trim();
  const words = base.split(' ').filter(Boolean);
  const out = new Set<string>();
  const forms = (w: string) => {
    const f = new Set([w]);
    if (w.length > 3 && /^[ודהלבכמש]/.test(w)) f.add(w.slice(1));
    if (w.length > 4 && /^(וד|דל|וה|ול|וב|דב)/.test(w)) f.add(w.slice(2));
    for (const x of [...f]) {
      const inner = x.slice(1, -1);
      f.add(x[0] + inner.replace(/[יו]/g, '') + x.slice(-1)); // defective
      if (x.length >= 3) f.add(x[0] + 'י' + x.slice(1)); // full spelling (one י after the first letter)
    }
    return [...f].filter((y) => y.length >= 2);
  };
  forms(words.join(' ')).forEach((x) => out.add(x));
  if (words.length > 1) for (const w of words) forms(w).forEach((x) => out.add(x));
  out.delete(base); // already looked up by the comparison
  return [...out].slice(0, 12);
}

async function jastrowEntries(forms: string[], ref: string): Promise<JEntry[]> {
  type Raw = { headword?: string; parent_lexicon?: string; content?: unknown };
  const raw: Raw[] = [];
  for (const t of forms) {
    const list = await sefaria<Raw[]>(`/api/words/${encodeURIComponent(t)}?lookup_ref=${encodeURIComponent(ref)}`);
    for (const e of Array.isArray(list) ? list : []) if ((e.parent_lexicon ?? '').includes('Jastrow') && !raw.some((r) => r.headword === e.headword)) raw.push(e);
  }
  return raw.map(parseJastrow).filter((e) => e.senses.length).slice(0, 8);
}

async function jastrowPick(w: Word, cs: Ctx[], entries: JEntry[]) {
  if (!entries.length) return null;
  const sents = cs.slice(0, 3).map((c) => ({ ref: c.ref, aramaic: phrase(c), english: c.enHtml.replace(/<(?!\/?b>)[^>]+>/g, '').slice(0, 600) }));
  const cands = entries.map((e, i) => ({ id: i + 1, headword: e.headword, senses: e.senses.map((s) => ({ n: s.n, text: s.text.slice(0, 350) })) }));
  const prompt = `Which of these entries of Jastrow's dictionary is the word marked ⟦ ⟧ in the FIRST sentence (the English is the Koren-Steinsaltz translation, literal part in bold)? The other sentences show the same word elsewhere.
The spelling may differ a little (vowels, prefix, verb form); a homograph or a word that only looks alike is "different".
For each entry answer "same", "different" or "unclear"; for "same" give the number of the sense that fits the first sentence (0 if none fits it).
Reply only with JSON: [{"id": 1, "verdict": "same|different|unclear", "sense": 2}]

Word: ${w.he}
Sentences: ${JSON.stringify(sents)}
Entries: ${JSON.stringify(cands)}`;
  const [a, b] = await Promise.all([ask(prompt, 800, 'lex-jastrow-1', STRONG), ask(prompt, 800, 'lex-jastrow-2', MODEL)]);
  const A = new Map(jsonArr<{ id: number; verdict: string; sense?: number }>(a).map((x) => [x.id, x]));
  const B = new Map(jsonArr<{ id: number; verdict: string; sense?: number }>(b).map((x) => [x.id, x]));
  for (let i = 0; i < entries.length; i++) {
    const x = A.get(i + 1);
    const y = B.get(i + 1);
    if (x?.verdict === 'same' && y?.verdict === 'same') {
      const sense = x.sense && x.sense === y.sense ? x.sense : 0;
      const am = amudOf(cs[0].ref);
      const cites = sense ? entries[i].senses[sense - 1]?.cites ?? [] : [];
      const citesHere = !!am && cites.some((r) => amudOf(r)?.tractate === am.tractate && amudOf(r)?.daf === am.daf);
      return { headword: entries[i].headword, senses: entries[i].senses, sense, citesHere };
    }
  }
  return null;
}

async function jastrowStage() {
  const lex = LEXW;
  const info = (INFOW as unknown as { words: Record<string, { contexts: Ctx[] }> }).words;
  const ev = (EVIDENCEW as unknown as { words: Record<string, { jas?: unknown; frank?: unknown[] }> }).words;
  if (ADDITIONS && !Object.keys(ev).length && !DRY_RUN) throw new Error(`${path.join(RES, 'lexicon-evidence.json')} missing: run the lexicon stage (WORDLIST=additions) first`);
  const todo = lex.filter((w) => !ev[w.n]?.jas && !ev[w.n]?.frank?.length && info[w.n]?.contexts?.length);
  log(`${todo.length} words without a dictionary`);
  if (DRY_RUN) {
    // two blind reads (strong + other model) per word whose Sefaria lookups find Jastrow entries; Sefaria is free
    const est = 0.05 * todo.length;
    log(`DRY RUN (${ADDITIONS ? 'additions' : 'Core'}) — jastrow stage, no API call: ${lex.length} words, ${todo.length} without a dictionary${Object.keys(ev).length ? '' : ' (no evidence file yet: every word with a passage counted; the lexicon stage comes first)'}; at most ${todo.length * 12} Sefaria lookups (free); ESTIMATED COST at most $${est.toFixed(0)} (≈ $0.05 per word, two reads), cap $${CAP}`);
    return;
  }
  const out: Record<string, unknown> = {};
  const tried: Record<string, string[]> = {};
  for (const w of todo) {
    const forms = spellings(w.search ?? w.he); // an addition: its Bavli form
    tried[w.n] = forms;
    try {
      const entries = await jastrowEntries(forms, info[w.n].contexts[0].ref);
      const pick = await jastrowPick(w, info[w.n].contexts, entries);
      if (pick) out[w.n] = pick;
      log(`N° ${w.n} ${w.he}: ${entries.length} entries → ${pick ? `${pick.headword} (sense ${pick.sense})` : 'none'} · $${spent().toFixed(2)}`);
    } catch (e) {
      log(`N° ${w.n}: ${(e as Error).message}`);
      if (/cap of/.test((e as Error).message)) break;
    }
  }
  fs.writeFileSync(path.join(RES, 'lexicon-jastrow-recover.json'), JSON.stringify({ updated: new Date().toISOString(), cost: stepCost(), tried, words: out }, null, 1));
  log(`found ${Object.keys(out).length} of ${todo.length} · cost $${spent().toFixed(2)}`);
  if (ADDITIONS) saveSpend(spent());
}

// ---------- "· context" badges ----------
async function contextStage() {
  const src = (SOURCESW as unknown as { words: Record<string, { badges?: string[] }> }).words;
  const ev = (EVIDENCEW as unknown as { words: Record<string, { main: { ref: string; he: string; hlStart: number; hlEnd: number; enHtml: string }; agree: Record<string, string>; stz?: { explanation: string } }> }).words;
  const lex = new Map(LEXW.map((w) => [String(w.n), w]));
  const all: { n: string; source: string }[] = [];
  for (const [n, s] of Object.entries(src)) for (const b of s.badges ?? []) if (/· context/.test(b) && ev[n]?.agree?.[b.split(' · ')[0]]) all.push({ n, source: b.split(' · ')[0] });
  // ~50, spread over the list (every k-th), so all sources and levels are represented
  const k = Math.max(1, Math.floor(all.length / 50));
  const sample = all.filter((_, i) => i % k === 0).slice(0, 50);
  log(`${all.length} context badges with a quote, ${sample.length} checked`);
  const results: { n: string; source: string; verdict: string; why: string }[] = [];
  for (const x of sample) {
    const e = ev[x.n];
    const w = lex.get(x.n)!;
    const quote = e.agree[x.source];
    const prompt = `A Talmud vocabulary list says the expression ${w.he} means "${w.en}" in this sentence:
${markOccurrence(e.main.he, e.main.hlStart, e.main.hlEnd)}
English (Koren-Steinsaltz, literal part in bold): ${e.main.enHtml.replace(/<(?!\/?b>)[^>]+>/g, '').slice(0, 700)}

The source "${x.source}" does not translate the word literally with this meaning, but its explanation says: "${quote}"
Does this explanation clearly give the meaning "${w.en}" to the marked words here (not to a neighbouring word, not a looser idea)?
Reply only with JSON: {"verdict": "yes" | "partly" | "no", "why": "one short sentence"}`;
    try {
      const t = await ask(prompt, 300, 'context-check', STRONG);
      const m = t.match(/\{[\s\S]*\}/);
      const j = m ? (JSON.parse(m[0]) as { verdict: string; why: string }) : { verdict: 'unclear', why: t.slice(0, 120) };
      results.push({ ...x, verdict: j.verdict, why: j.why });
    } catch (err) {
      log(`N° ${x.n}: ${(err as Error).message}`);
      if (/cap of/.test((err as Error).message)) break;
    }
  }
  const count = (v: string) => results.filter((r) => r.verdict === v).length;
  const summary = { total: all.length, checked: results.length, yes: count('yes'), partly: count('partly'), no: count('no') };
  fs.writeFileSync(path.join(RES, 'context-check.json'), JSON.stringify({ updated: new Date().toISOString(), cost: stepCost(), summary, results }, null, 1));
  log('summary', summary, `cost $${spent().toFixed(2)}`);
}

// ---------- Steinsaltz HE "· context" badges whose explanation contains the word: explains it, or only repeats it? ----------
async function repeatStage() {
  const only = new Set((process.env.LEX_WORDS || '').split(',').map((x) => x.trim()).filter(Boolean));
  const ev = (EVIDENCEW as unknown as { words: Record<string, { main: { he: string; hlStart: number; hlEnd: number; enHtml: string }; agree: Record<string, string> }> }).words;
  const lex = new Map(LEXW.map((w) => [String(w.n), w]));
  const results: { n: string; verdict: string; why: string }[] = [];
  await Promise.all([...only].map(async (n) => {
    const e = ev[n];
    const w = lex.get(n);
    const quote = e?.agree?.['Steinsaltz HE'];
    if (!e || !w || !quote) return;
    const prompt = `In this Talmud sentence the expression ${w.he} is marked ⟦ ⟧; a vocabulary list says it means "${w.en}":
${markOccurrence(e.main.he, e.main.hlStart, e.main.hlEnd)}
English (Koren-Steinsaltz, literal part in bold): ${e.main.enHtml.replace(/<(?!\/?b>)[^>]+>/g, '').slice(0, 600)}

Steinsaltz's modern Hebrew explanation of this passage says: "${quote}"
Does this explanation EXPLAIN what the marked word means (by other words, a gloss, a paraphrase that shows its sense), or does it only REPEAT the word (the same word, maybe with a prefix or another form) without saying what it means?
Reply only with JSON: {"verdict": "explains" | "repeats", "why": "one short sentence"}`;
    try {
      const t = await ask(prompt, 300, 'repeat-check', STRONG);
      const m = t.match(/\{[\s\S]*\}/);
      const j = m ? (JSON.parse(m[0]) as { verdict: string; why: string }) : { verdict: 'unclear', why: t.slice(0, 120) };
      results.push({ n, verdict: j.verdict, why: j.why });
    } catch (err) {
      log(`N° ${n}: ${(err as Error).message}`);
    }
  }));
  const repeats = results.filter((r) => r.verdict === 'repeats').map((r) => r.n);
  fs.writeFileSync(path.join(RES, 'context-repeat.json'), JSON.stringify({ updated: new Date().toISOString(), cost: stepCost(), checked: results.length, repeats, results }, null, 1));
  log(`checked ${results.length} · only repeat the word: ${repeats.length} · cost $${spent().toFixed(2)}`);
}

(STAGE === 'context' ? contextStage() : STAGE === 'repeat' ? repeatStage() : jastrowStage()).catch((e) => {
  console.error(e);
  process.exit(1);
});
