// French for the cards of a daf (method v4, owner 2026-12-15) — the same rule as the Core words (lexicon-fr.ts):
//   - a Core word on the daf: the French of the approved meaning it has here (sense chosen by v4), from the reviewed
//     Lexique (core-senses-lexique.json) — never translated again;
//   - a card the owner reviewed: French of his meaning (his own French when he gave one);
//   - every other card: translated in ITS daf sentence (CLAUDE_MODEL), then checked (JUDGE1_MODEL) — the check's
//     French wins when it gives one.
// Daf terms have no alternate meanings (a daf term is taught in the meaning of its own sentence; pending the owner's
// review of the daf-term procedure). Reads and writes the v4 daf files: PRIVATE_DIR/results/data/<Tractate>/<amud>.json
// (meaningFr, acceptedFr); log of what was made: PRIVATE_DIR/results/daf-fr.json.
// Env: ANTHROPIC_API_KEY, PRIVATE_DIR, CLAUDE_MODEL, JUDGE1_MODEL, PAGES ("Beitzah:2a-20b,Berakhot:2a-5b"; empty = all).
import fs from 'node:fs';
import path from 'node:path';
import { stripHtml } from '../src/lib/hebrew';
import { variants } from '../src/lib/shared';
import { cacheGet, cachePut, countStep, PRIVATE, stepCost, coreNOf } from './v4';
import { STYLE } from './fr-style';
import type { CoreWord } from './core-reviewed';

const KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const STRONG = process.env.JUDGE1_MODEL || 'claude-opus-5-5';
const DATA = path.join(PRIVATE, 'results', 'data');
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

type Card = { id: string; kind: string; he: string; ref: string; sentenceHe: string; hlStart: number; hlEnd: number; sentenceEnHtml: string; phraseEnHtml?: string; meaningEn: string; meaningFr: string; acceptedFr: string[]; sense?: string; status?: string };
type DafFile = { ref: string; master: Card[]; page: Card[] };
const CORE: Record<string, CoreWord> = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(PRIVATE, 'results', 'core-senses-lexique.json'), 'utf8'));
  } catch {
    return {};
  }
})();
const REVIEWED: Record<string, { verdict: string; mainFr?: string }> = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join('public', 'data', 'corrections.json'), 'utf8')).cards ?? {};
  } catch {
    return {};
  }
})();

/** French of a Core word's approved meaning on this daf, or '' when the meaning is not one of them. */
function coreFr(c: Card): string {
  if (!c.id.startsWith('lx:')) return '';
  const w = CORE[coreNOf(c.id)];
  const s = w?.senses.find((x) => x.id === c.sense || x.gloss === c.meaningEn);
  return s?.fr ?? '';
}

function pagesWanted(): string[] {
  const all: string[] = [];
  for (const t of fs.existsSync(DATA) ? fs.readdirSync(DATA) : []) {
    const dir = path.join(DATA, t);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) all.push(`${t} ${f.slice(0, -5)}`);
  }
  const want = (process.env.PAGES || '').trim();
  if (!want) return all;
  const amudN = (d: string) => parseInt(d) * 2 + (d.endsWith('b') ? 1 : 0);
  return all.filter((ref) => want.split(',').some((spec) => {
    const [t, range] = spec.split(':');
    const [tt, d] = [ref.slice(0, ref.lastIndexOf(' ')), ref.slice(ref.lastIndexOf(' ') + 1)];
    if (tt !== t.trim()) return false;
    if (!range) return true;
    const [a, b] = range.split('-');
    return amudN(d) >= amudN(a) && amudN(d) <= amudN(b ?? a);
  }));
}

async function frenchOf(ref: string, cards: Card[]) {
  const list = cards.map((c, i) => `[${i}] «${c.sentenceHe.slice(c.hlStart, c.hlEnd)}» = "${c.meaningEn}"\n     Sentence ${c.ref}: ${short(c.sentenceHe, 400)}\n     English: ${short(plain(c.phraseEnHtml || c.sentenceEnHtml), 500)}`).join('\n');
  const t = jsonObj<{ fr?: Record<string, string> }>(await ask(`Study cards of the Gemara, ${ref}. Translate the English meaning in quotes of each card into French (only that meaning, NOT the sentence), reading it in its sentence so the French fits how the expression is used here. ${STYLE}

${list}

Give one French for every card, numbered as below. JSON only: {"fr": {"0": "…", "1": "…"}}`, 4000, 'daf fr translate', MODEL));
  const draft = cards.map((_, i) => t?.fr?.[String(i)] ?? '');
  const c = jsonObj<{ items?: Record<string, { ok?: boolean; fr?: string; why?: string }> }>(await ask(`You check the French of study cards of the Gemara, ${ref}. For each card: does the French render the English meaning faithfully, as the expression is used in its sentence? ${STYLE}
Answer ok=true if it is right (small style differences are fine). Otherwise ok=false, the better French and a short reason (in English).

${cards.map((x, i) => `[${i}] «${x.sentenceHe.slice(x.hlStart, x.hlEnd)}» = "${x.meaningEn}" · French: "${draft[i]}"\n     Sentence ${x.ref}: ${short(x.sentenceHe, 400)}\n     English: ${short(plain(x.phraseEnHtml || x.sentenceEnHtml), 500)}`).join('\n')}

JSON only: {"items": {"0": {"ok": true}, "1": {"ok": false, "fr": "…", "why": "…"}}}`, 4000, 'daf fr check', STRONG));
  return cards.map((_, i) => {
    const v = c?.items?.[String(i)];
    const bad = v && v.ok === false && !!v.fr;
    return { fr: bad ? v!.fr! : draft[i] || v?.fr || '', corrected: bad ? { from: draft[i], why: v!.why } : undefined };
  });
}

async function run() {
  if (!KEY) throw new Error('ANTHROPIC_API_KEY missing');
  if (!Object.keys(CORE).length) throw new Error('core-senses-lexique.json missing: run scripts/core-reviewed.ts first');
  const pages = pagesWanted();
  const logFile = path.join(PRIVATE, 'results', 'daf-fr.json');
  const done: Record<string, Record<string, unknown>> = fs.existsSync(logFile) ? JSON.parse(fs.readFileSync(logFile, 'utf8')) : {};
  log(`${pages.length} amudim`);
  for (const ref of pages) {
    const [t, d] = [ref.slice(0, ref.lastIndexOf(' ')), ref.slice(ref.lastIndexOf(' ') + 1)];
    const file = path.join(DATA, t, `${d}.json`);
    const page = JSON.parse(fs.readFileSync(file, 'utf8')) as DafFile;
    const cards = [...(page.master ?? []), ...(page.page ?? [])];
    const rec: Record<string, unknown> = {};
    const todo: Card[] = [];
    for (const c of cards) {
      const own = REVIEWED[`${c.id}@${c.ref}`]?.mainFr;
      const core = coreFr(c);
      if (own) Object.assign(c, { meaningFr: own }), (rec[c.id] = { from: 'owner', fr: own });
      else if (core) Object.assign(c, { meaningFr: core }), (rec[c.id] = { from: 'core', fr: core });
      else todo.push(c);
    }
    for (let k = 0; k < todo.length; k += 20) {
      const part = todo.slice(k, k + 20);
      const out = await frenchOf(ref, part);
      part.forEach((c, j) => {
        c.meaningFr = out[j].fr;
        rec[c.id] = { from: 'made', fr: out[j].fr, ...(out[j].corrected ? { corrected: out[j].corrected } : {}) };
      });
    }
    for (const c of cards) if (c.meaningFr) c.acceptedFr = [...new Set([...(c.acceptedFr ?? []), ...variants(c.meaningFr)])];
    fs.writeFileSync(file, JSON.stringify(page));
    done[ref] = rec;
    fs.writeFileSync(logFile, JSON.stringify(done, null, 1));
    log(`${ref}: ${cards.length} cards (${todo.length} translated) · $${spent().toFixed(2)}`);
  }
  fs.writeFileSync(path.join(PRIVATE, 'results', 'daf-fr-cost.json'), JSON.stringify(stepCost(), null, 1));
}
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
