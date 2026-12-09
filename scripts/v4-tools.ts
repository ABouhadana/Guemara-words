// Method v4 test tools. STAGE=senses | calibrate | score (results in the private repo, see scripts/v4.ts).
//   senses:    draft closed list of senses for the 200 core words (Sefaria + Jastrow, blind to ArtScroll), approved: false
//   calibrate: the ArtScroll checker re-grades the cards of Beitzah 2a–14b that were graded by hand (gold verdicts)
//   score:     compares the v4 cards of 2a–14b with the gold verdicts (fixes, regressions, cards left to the owner)
import fs from 'node:fs';
import path from 'node:path';
import MOTS from '../src/data/gemara-mots.json';
import { normWord, stripHtml } from '../src/lib/hebrew';
import { boldOnlyHtml, parseJSONArray } from '../src/lib/shared';
import type { WordEntry } from '../src/lib/words';
import { findOccurrences, loadOccurrences } from './corpus';
import { jastrow } from './check';
import { artCheckPrompt, artscroll, ArtVerdict, codeChecks, cacheGet, cachePut, countStep, PRIVATE, stepCost, steps, CoreSenses } from './v4';

const KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const STAGE = process.env.STAGE || 'score';
const RESULTS = path.join(PRIVATE, 'results');
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const write = (file: string, data: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data, null, 1));
};
const read = <T,>(file: string, fb: T): T => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fb;
  }
};

let active = 0;
const waiting: (() => void)[] = [];
async function ask(prompt: string, maxTokens: number, step: string, model = MODEL): Promise<string> {
  const k = `${model}|${maxTokens}|${prompt}`;
  const hit = cacheGet<{ text: string }>('claude', k);
  if (hit) return countStep(step, model, true), hit.text;
  if (active >= 3) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
        signal: AbortSignal.timeout(240_000),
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
  } finally {
    active--;
    waiting.shift()?.();
  }
}

// Sefaria (only for Jastrow), cached like the build
let last = 0;
async function sefaria<T>(url: string): Promise<T> {
  const hit = cacheGet<T>('sefaria', url);
  if (hit !== undefined) return hit;
  const w = last + 1000 - Date.now();
  if (w > 0) await sleep(w);
  last = Date.now();
  const res = await fetch('https://www.sefaria.org' + url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Sefaria ${res.status}`);
  const d = (await res.json()) as T;
  cachePut('sefaria', url, d);
  return d;
}

type Gold = { problems: { ref: string; he: string; verdict: '≈' | '✗'; corrected: string; before: string; cause: string }[] };
const gold = () => read<Gold>(path.join(PRIVATE, 'gold', 'beitzah-2a-14b-verdicts.json'), { problems: [] });
const PAGES = [...Array(13)].flatMap((_, k) => [`${k + 2}a`, `${k + 2}b`]);
const gkey = (ref: string, he: string) => `${ref}|${normWord(he)}`;

async function senses() {
  const occ = await loadOccurrences(log);
  const words = MOTS as { n: number; he: string; en: string }[];
  const out: CoreSenses = read(path.join(RESULTS, 'core-senses.json'), {});
  const todo = words.filter((w) => !out[w.n]);
  log(`${todo.length} core words to describe`);
  for (let k = 0; k < todo.length; k += 5) {
    const batch = todo.slice(k, k + 5);
    const items = await Promise.all(
      batch.map(async (w) => {
        const places = findOccurrences(occ, w.he, '', 25).map((s) => ({ ref: s.ref, english: boldOnlyHtml(s.enHtml).slice(0, 500), aramaic: stripHtml(s.he).slice(0, 300) }));
        const jas = await jastrow({ sefaria } as unknown as Parameters<typeof jastrow>[0], w.he, places[0]?.ref ?? 'Berakhot 2a').catch(() => '');
        return { n: w.n, he: w.he, list_meaning: w.en, jastrow: jas.slice(0, 1200), places };
      }),
    );
    const prompt = `For each Aramaic core word of the Talmud below, list its distinct senses as used in the Bavli, from the sample places (Sefaria Aramaic + William Davidson English, literal translation in <b>bold</b>) and Jastrow's entry. Merge mere wording variants; keep real differences of sense (e.g. אֶלָּא: "rather" (introduces a correction), "only/except" (after a negation), "but" (contrast), "unless"). For each sense: "id" (short, e.g. "rather"), "gloss" (the meaning to teach, at most 6 words, complete: keep pronouns like "said to him"), "when" (how to recognize it, one line), "examples" (1–3 refs from the places). Order senses from most to least frequent in the sample. Do not use any other published translation.
Reply only with a JSON array: [{"n": 31, "senses": [{"id": "...", "gloss": "...", "when": "...", "examples": ["..."]}]}]

${JSON.stringify(items, null, 1)}`;
    try {
      for (const r of parseJSONArray<{ n: number; senses: CoreSenses[string]['senses'] }>(await ask(prompt, 8000, 'senses'))) {
        const w = words.find((x) => x.n === r.n);
        if (w && Array.isArray(r.senses) && r.senses.length) out[w.n] = { he: w.he, senses: r.senses, approved: false };
      }
    } catch (e) {
      log(`senses failed for ${batch.map((b) => b.n).join(',')}: ${(e as Error).message}`);
    }
    write(path.join(RESULTS, 'core-senses.json'), out);
  }
  log(`${Object.keys(out).length}/200 core words have a draft sense list`);
}

const MAP: Record<string, string> = { agree: '✓', close: '≈', disagree: '✗', not_found: '?' };
async function calibrate() {
  const g = new Map(gold().problems.map((p) => [gkey(p.ref, p.he), p]));
  const rows: { ref: string; he: string; meaning: string; gold: string; checker: string; issue?: string | null }[] = [];
  for (const daf of PAGES) {
    const f = read<{ master: WordEntry[]; page: WordEntry[] } | null>(path.join('public', 'data', 'Beitzah', `${daf}.json`), null);
    const art = artscroll('Beitzah', daf);
    if (!f || !art) {
      log(`${daf}: missing ${!f ? 'cards' : 'ArtScroll text'}`);
      continue;
    }
    const cards = [...f.master, ...f.page];
    const verdict = new Map<number, ArtVerdict>();
    for (let k = 0; k < cards.length; k += 25) {
      const part = cards.slice(k, k + 25).map((e, j) => ({ i: k + j, e, meaning: e.meaningEn }));
      try {
        for (const v of parseJSONArray<ArtVerdict>(await ask(artCheckPrompt(art, part), 6000, 'calibrate'))) verdict.set(v.i, v);
      } catch (e) {
        log(`${daf}: ${(e as Error).message}`);
      }
    }
    cards.forEach((e, i) => {
      const gp = g.get(gkey(e.ref, e.he));
      rows.push({ ref: e.ref, he: e.he, meaning: e.meaningEn, gold: gp?.verdict ?? '✓', checker: MAP[verdict.get(i)?.verdict ?? 'not_found'] ?? '?', issue: verdict.get(i)?.issue });
    });
    log(`${daf}: ${cards.length} cards graded`);
  }
  const m: Record<string, Record<string, number>> = {};
  for (const r of rows) {
    const row = (m[r.gold] ??= {});
    row[r.checker] = (row[r.checker] ?? 0) + 1;
  }
  const same = rows.filter((r) => r.gold === r.checker).length;
  const bad = rows.filter((r) => r.gold !== '✓');
  const caught = bad.filter((r) => r.checker === '≈' || r.checker === '✗').length;
  const falseAlarm = rows.filter((r) => r.gold === '✓' && (r.checker === '≈' || r.checker === '✗')).length;
  const summary = {
    cards: rows.length,
    exactAgreement: Math.round((same / Math.max(1, rows.length)) * 1000) / 10,
    problemsCaught: `${caught}/${bad.length}`,
    falseAlarms: `${falseAlarm}/${rows.filter((r) => r.gold === '✓').length}`,
    notFound: rows.filter((r) => r.checker === '?').length,
    // what the method actually uses: free code checks OR the ArtScroll checker (close/disagree/not found → not auto)
    safetyNet: (() => {
      const flagged = (r: (typeof rows)[number]) => codeChecks(r.he, r.meaning).length > 0 || r.checker !== '✓';
      return {
        problemsStopped: `${bad.filter(flagged).length}/${bad.length}`,
        rightCardsSentToJudges: `${rows.filter((r) => r.gold === '✓' && flagged(r)).length}/${rows.filter((r) => r.gold === '✓').length}`,
        problemsAutoAccepted: bad.filter((r) => !flagged(r)).map((r) => `${r.ref} ${r.he} = ${r.meaning}`),
      };
    })(),
    matrix: m,
    cost: stepCost(),
    steps,
  };
  write(path.join(RESULTS, 'calibration.json'), { summary, rows });
  log('Calibration', JSON.stringify(summary));
}

async function score() {
  const g = new Map(gold().problems.map((p) => [gkey(p.ref, p.he), p]));
  const out: Record<string, unknown>[] = [];
  const perPage: Record<string, Record<string, number>> = {};
  let oldCards = 0;
  const seen = new Set<string>();
  for (const daf of PAGES) {
    const old = read<{ master: WordEntry[]; page: WordEntry[] } | null>(path.join('public', 'data', 'Beitzah', `${daf}.json`), null);
    const neu = read<{ master: (WordEntry & { status: string; as?: string; literalEn: string; why?: string; checks?: string[]; judges?: string[] })[]; page: (WordEntry & { status: string; as?: string; literalEn: string; why?: string; checks?: string[]; judges?: string[] })[] } | null>(path.join(RESULTS, 'data', 'Beitzah', `${daf}.json`), null);
    if (!old || !neu) continue;
    const oldBy = new Map([...old.master, ...old.page].map((e) => [gkey(e.ref, e.he), e]));
    oldCards += oldBy.size;
    const st = (perPage[daf] = {} as Record<string, number>);
    for (const c of [...neu.master, ...neu.page]) {
      st[c.status] = (st[c.status] ?? 0) + 1;
      const k = gkey(c.ref, c.he);
      seen.add(k);
      const o = oldBy.get(k);
      const gp = g.get(k);
      out.push({ daf, ref: c.ref, he: c.he, old: o?.meaningEn ?? null, gold: o ? gp?.verdict ?? '✓' : 'new card', goldFix: gp?.corrected ?? null, now: c.meaningEn, literal: c.literalEn, changed: o ? o.meaningEn !== c.meaningEn : null, status: c.status, artscroll: c.as ?? null, why: c.why ?? null, checks: c.checks ?? null, judges: c.judges ?? null });
    }
  }
  const matched = out.filter((r) => r.gold !== 'new card');
  const probs = matched.filter((r) => r.gold === '≈' || r.gold === '✗');
  const rights = matched.filter((r) => r.gold === '✓');
  const lost = [...g.keys()].filter((k) => !seen.has(k)).length;
  const summary = {
    v4Cards: out.length,
    oldCards,
    matched: matched.length,
    newCards: out.length - matched.length,
    goldProblemsMatched: probs.length,
    goldProblemsNoLongerCards: lost,
    problemsChangedOrEscalated: probs.filter((r) => r.changed || r.status !== 'auto').length,
    problemsAutoAcceptedUnchanged: probs.filter((r) => !r.changed && r.status === 'auto').length,
    rightCardsChanged: rights.filter((r) => r.changed).length,
    rightCardsNotAuto: rights.filter((r) => r.status !== 'auto').length,
    status: out.reduce<Record<string, number>>((a, r) => {
      const k = String(r.status);
      a[k] = (a[k] ?? 0) + 1;
      return a;
    }, {}),
    ownerPerAmud: Math.round(((out.filter((r) => r.status === 'owner').length / Math.max(1, Object.keys(perPage).length)) * 10)) / 10,
    perPage,
  };
  write(path.join(RESULTS, 'score.json'), { summary, rows: out });
  log('Score', JSON.stringify(summary));
}

(async () => {
  if (STAGE !== 'score' && !KEY) throw new Error('ANTHROPIC_API_KEY missing');
  if (STAGE === 'senses') await senses();
  else if (STAGE === 'calibrate') await calibrate();
  else await score();
  write(path.join(RESULTS, `steps-${STAGE}.json`), { steps, cost: stepCost() });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
