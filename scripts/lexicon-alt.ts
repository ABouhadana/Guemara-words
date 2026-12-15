// Core words: a Gemara sentence for every meaning that has none (owner, 2026-12-14).
// Until now a meaning got a sentence only if the sort of the word's places (exact spelling) produced a group with
// nearly the same wording. Meanings that came from a dictionary (Jastrow, Frank) were therefore left without a
// sentence ("general sense", "Frank p. N") although the Lexique words are key words of the Talmud.
// Here, for each such meaning, and for the 6 Lexique words whose exact form is not in the Bavli:
//   1. candidates (code, free): the places the dictionary cites first, then every place of the word in ANY form
//      (prefixes ודבלהכמש, plural/suffixes, ו/י spellings, verb forms), ranked by how much the place's English
//      (Sefaria = Koren-Steinsaltz) says the meaning; pages the owner recorded in ArtScroll come first on a tie;
//   2. read 1 (CLAUDE_MODEL): the word in its passage (the sentence before and after) — does it have this meaning
//      here? the English words that show it must be quoted (code checks the quote); is the meaning a distinct
//      meaning or only another wording of the main meaning?
//   3. read 2 (JUDGE1_MODEL), blind to read 1: the same questions on read 1's best places; on a recorded page,
//      ArtScroll's text of the amud too (its quote is checked as well).
//   A place is kept only when both reads say yes. Both say "another wording of the main meaning" → it goes into
//   the main meaning's note. No place found → the meaning stays, marked "no Gemara sentence found".
// Output: PRIVATE_DIR/results/lexicon-alt.json (merged into the app by scripts/lexicon-alt-merge.ts).
// Env: ANTHROPIC_API_KEY, PRIVATE_DIR, CLAUDE_MODEL, JUDGE1_MODEL, ALT_ONLY (ids "18#0,1#1" or "test").
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import LEX from '../src/data/lexique-500.json';
import SOURCES from '../public/data/lexicon-sources.json';
import EVIDENCE from '../public/data/lexicon-evidence.json';
import { stripHtml } from '../src/lib/hebrew';
import { cacheGet, cachePut, countStep, PRIVATE, stepCost } from './v4';

const KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const STRONG = process.env.JUDGE1_MODEL || 'claude-opus-5-5';
const RES = path.join(PRIVATE, 'results');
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

// ---------- the Bavli ----------
type Row = { ref: string; amud: string; he: string; sk: string; en: string; i: number };
const strip = (s: string) => stripHtml(s).replace(/[֑-ׇ]/g, '');
const plain = (s: string) => stripHtml(s).replace(/\s+/g, ' ').trim();
function loadBavli(): Row[] {
  const dir = path.join(PRIVATE, 'corpus', 'bavli');
  const rows: Row[] = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.he.json.gz')).sort()) {
    const tr = f.slice(0, -'.he.json.gz'.length);
    const he = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, f))).toString()).text as string[][];
    const en = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, `${tr}.en.json.gz`))).toString()).text as string[][];
    he.forEach((segs, a) => {
      const amud = `${tr} ${Math.floor(a / 2) + 1}${a % 2 ? 'b' : 'a'}`;
      segs.forEach((h, j) => rows.push({ ref: `${amud}:${j + 1}`, amud, he: stripHtml(h), sk: strip(h), en: en[a]?.[j] ?? '', i: rows.length }));
    });
  }
  return rows;
}

// pages the owner recorded in ArtScroll, and the OCR text of those that were read
const RECORDED = (amud: string) => {
  const m = amud.match(/^(Beitzah|Berakhot) (\d+)([ab])$/);
  if (!m) return false;
  const d = Number(m[2]);
  return m[1] === 'Beitzah' ? d >= 2 && d <= 40 : d >= 2 && d <= 64;
};
let ART: Record<string, string[] | string> = {};
try {
  ART = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(RES, 'artscroll-screen-text.json.gz'))).toString());
} catch {
  /* no ArtScroll text */
}
const artText = (amud: string) => {
  const v = ART[amud];
  return !v ? '' : Array.isArray(v) ? v.join('\n') : v;
};

// ---------- what to look for ----------
type Lex = { n: number; he: string; en: string; fr?: string };
const LEXW = (LEX as unknown as { words?: Lex[] }).words ?? (LEX as unknown as Lex[]);
const lex = (n: number) => LEXW.find((w) => w.n === n)!;
type Other = { text: string; sources: string[]; detail?: string; srcText?: string; ref?: string; he?: string };
const SRC = (SOURCES as unknown as { words: Record<string, { other?: Other[] }> }).words;
const EV = (EVIDENCE as unknown as { words: Record<string, { jas?: { senses?: { text: string; cites?: string[] }[] }; main?: { ref: string } }> }).words;

/** Search forms for the Lexique words not found as written (owner, 2026-12-14: take the form that is in the Gemara). */
const FORMS: Record<number, { pattern: string; meaning: string; display?: string }> = {
  170: { pattern: '^[ודו]{0,2}(גריס|גרסי|גרס|גרסו)[.,:;?!]*$', meaning: 'studies, learns (by repetition)', display: 'גָּרֵיס' },
  237: { pattern: '^מד[א-ת]{2,}', meaning: 'from the fact that' },
  240: { pattern: '^[ובד]{0,2}דיוקא[.,:;?!]*$', meaning: 'an inference from the precise wording' },
  363: { pattern: 'דבר שאינו מתכוו?י?ן', meaning: 'an unintended act (whose forbidden result one does not intend)' },
  418: { pattern: 'פסקא דדינא', meaning: 'a legal ruling', display: 'פִּסְקָא דְּדִינָא' },
  480: { pattern: '^[ודל]{0,2}(מסייע|מסייעא|מסייעי|לסיועי|לסיועיה|סייעתא|סיועא|תסייע)[.,:;?!]*$', meaning: 'supports, corroborates' },
};

type Target = { id: string; n: number; word: string; main: string; meaning: string; kind: 'alt' | 'main'; cites: string[]; sources: string[]; pattern?: string };
function targets(): Target[] {
  const out: Target[] = [];
  for (const [k, v] of Object.entries(SRC)) {
    (v.other ?? []).forEach((o, i) => {
      if (o.ref && o.he) return;
      const w = lex(Number(k));
      const senses = EV[k]?.jas?.senses ?? [];
      const head = (o.srcText ?? o.text).split(/[.;]/)[0].trim().toLowerCase().slice(0, 18);
      const cites = o.sources.includes('Jastrow') ? senses.filter((s) => head && s.text.toLowerCase().includes(head)).flatMap((s) => s.cites ?? []) : [];
      out.push({ id: `${k}#${i}`, n: Number(k), word: w.he.replace(/[?!.]/g, ''), main: w.en, meaning: o.text, kind: 'alt', cites, sources: o.sources });
    });
  }
  for (const [n, f] of Object.entries(FORMS)) {
    const w = lex(Number(n));
    out.push({ id: `${n}#main`, n: Number(n), word: w.he, main: w.en, meaning: f.meaning, kind: 'main', cites: [], sources: ['Lexique'], pattern: f.pattern });
  }
  return out;
}

// ---------- candidates (free) ----------
const PREF = '[ודבלהכמש]{0,3}';
function tokenRegex(word: string): RegExp {
  let sk = strip(word).replace(/[^א-ת ]/g, '').trim();
  if (sk.includes(' ')) return new RegExp(sk.split(' ').map((w) => w.split('').join('[וי]?')).join('\\s+'));
  if (sk.length <= 2) return new RegExp(`^ו?${sk}[.,:;?!״"]*$`); // two letters: no prefix (ד+מי is דמי)
  if (sk.length <= 3) return new RegExp(`^${PREF}${sk.split('').join('[וי]?')}(ין|ינן|ינא|ינהו|ן|ה|ו|י|ת|תא|תי|תו|יה|יהו|ים|ות|נא|נן)?[.,:;?!״"]*$`); // 3 letters: grammatical endings only
  if (sk.length > 3 && /[אה]$/.test(sk)) sk = sk.slice(0, -1); // final aleph/he varies (פשיטא → פשיטי)
  const letters = sk.split('').map((c, i) => (i === 0 ? c : `[וי]?${c}`)).join('');
  return new RegExp(`^${PREF}${letters}[א-ת]{0,4}[.,:;?!״"]*$`);
}
const STOP = new Set('that this with from which there their they have been does into than then them when where whom whose your also only very such some more most other about upon over under after before just like said says the and for not but are was were his her its one'.split(' '));
const stem = (w: string) => w.toLowerCase().replace(/[^a-z]/g, '').slice(0, 5);
const keys = (meaning: string) => {
  const ws = meaning.toLowerCase().replace(/\(.*?\)/g, ' ').split(/[^a-z]+/);
  const k = ws.filter((w) => w.length >= 3 && !STOP.has(w));
  return [...new Set((k.length ? k : ws.filter((w) => w.length >= 2)).map(stem))]; // "do": keep short words when nothing else
};

type Cand = { row: Row; start: number; end: number; score: number; cited: boolean; exact: boolean };
function spanOf(row: Row, rx: RegExp, phrase: boolean, exactSk: string): { start: number; end: number; exact: boolean } | null {
  if (phrase) {
    // find the phrase in the vocalized text by walking words
    const words = [...row.he.matchAll(/\S+/g)];
    const n = rx.source.split('\\s+').length;
    for (let i = 0; i + n <= words.length; i++) {
      const sk = words.slice(i, i + n).map((m) => strip(m[0])).join(' ');
      if (rx.test(sk)) return { start: words[i].index!, end: words[i + n - 1].index! + words[i + n - 1][0].length, exact: false };
    }
    return null;
  }
  for (const m of row.he.matchAll(/\S+/g)) {
    const sk = strip(m[0]);
    if (rx.test(sk)) return { start: m.index!, end: m.index! + m[0].replace(/[.,:;?!״"]+$/, '').length, exact: sk.replace(/[.,:;?!״"]+$/, '') === exactSk };
  }
  return null;
}
// Every form of the word is searched (owner's rule, 2026-12-15). ALT_SHALLOW=1 only for tests of the old way.
const DEEP = !process.env.ALT_SHALLOW;
const ALL_LIMIT = 6000; // up to this many places: read them all when nothing is found
const COMMON_READS = 3000; // above it (very common words): at most this many places with a clue (about $12); the rest only after the owner agrees
function candidates(t: Target, rows: Row[], byRef: Map<string, Row>, extra: string[] = [], exprs: string[] = [], forms: string[] = []): Cand[] {
  const formRx = forms.map((f) => strip(f).replace(/[^א-ת]/g, '')).filter((f) => f.length >= 2).map((f) => new RegExp(`^${PREF}${f}[.,:;?!״"]*$`));
  const phrase = !!t.pattern ? /\s/.test(t.pattern) && !t.pattern.startsWith('^') : strip(t.word).trim().includes(' ');
  const rx = t.pattern ? new RegExp(phrase ? t.pattern.replace(/ /g, '\\s+') : t.pattern) : tokenRegex(t.word);
  const exactSk = strip(t.word).replace(/[^א-ת ]/g, '').trim();
  const ks = [...new Set([...keys(t.meaning), ...extra.flatMap(keys)])];
  const out: Cand[] = [];
  const cited = new Set(t.cites.filter((c) => /:\d+$/.test(c) && byRef.has(c)));
  for (const row of rows) {
    let hitRx = rx, isPhrase = phrase;
    if (!(phrase ? rx.test(row.sk) : row.sk.split(/\s+/).some((w) => rx.test(w)))) {
      // deep pass: another spelling or form of the same word (e.g. אשתא for אש)
      const f = formRx.find((x) => row.sk.split(/\s+/).some((w) => x.test(w)));
      if (!f) continue;
      hitRx = f; isPhrase = false;
    }
    const sp = spanOf(row, hitRx, isPhrase, exactSk);
    if (!sp) continue;
    const bold = (row.en.match(/<b>[\s\S]*?<\/b>/g) ?? []).join(' ').toLowerCase().split(/[^a-z]+/).map(stem);
    const all = plain(row.en).toLowerCase().split(/[^a-z]+/).map(stem);
    let score = 0;
    for (const k of ks) score += bold.includes(k) ? 2 : all.includes(k) ? 1 : 0;
    const isCited = cited.has(row.ref);
    const isExpr = exprs.some((x) => x.length > 3 && row.sk.includes(x));
    if (score === 0 && !isCited && !isExpr && t.kind !== 'main' && !DEEP) continue; // a Lexique word's own form is always a candidate
    out.push({ row, ...sp, score: score + (isCited ? 10 : 0) + (isExpr ? 8 : 0) + (RECORDED(row.amud) ? 2 : 0), cited: isCited });
  }
  return out.sort((a, b) => b.score - a.score);
}

// ---------- the two reads ----------
const marked = (c: Cand) => `${c.row.he.slice(0, c.start)}«${c.row.he.slice(c.start, c.end)}»${c.row.he.slice(c.end)}`;
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
function block(c: Cand, i: number, rows: Row[]) {
  const prev = rows[c.row.i - 1]?.amud === c.row.amud ? rows[c.row.i - 1] : null;
  const next = rows[c.row.i + 1]?.amud === c.row.amud ? rows[c.row.i + 1] : null;
  return [
    `[${i}] ${c.row.ref}`,
    prev ? `  before: ${short(prev.he, 400)}\n  before (English): ${short(plain(prev.en), 500)}` : '',
    `  PASSAGE: ${short(marked(c), 900)}`,
    `  PASSAGE (English): ${short(plain(c.row.en), 1400)}`,
    next ? `  after: ${short(next.he, 300)}\n  after (English): ${short(plain(next.en), 400)}` : '',
  ].filter(Boolean).join('\n');
}
type Read = { distinct?: 'distinct' | 'same' | 'unsure'; places?: { i: number; verdict: 'yes' | 'no' | 'unsure'; quote?: string; artscroll?: string | null }[] };
function prompt(t: Target, cands: Cand[], rows: Row[], withArt: boolean) {
  const art = withArt ? [...new Set(cands.map((c) => c.row.amud))].filter((a) => artText(a)).map((a) => `ArtScroll's English for ${a} (OCR, may contain noise):\n${short(artText(a), 9000)}`).join('\n\n') : '';
  return `You are checking a Talmud vocabulary card for learners. Word (Aramaic/Hebrew): ${t.word}
Its main meaning on the card: "${t.main}".
${t.kind === 'alt' ? `A dictionary (${t.sources.join(', ')}) gives it ANOTHER meaning: "${t.meaning}".` : `We need a Gemara sentence where this word (in any form) means: "${t.meaning}".`}
Below are passages of the Babylonian Talmud where the word appears (marked «…», possibly with a prefix, suffix or in another form), each with the sentence before and after and the Koren-Steinsaltz English translation (bold = literal translation).

For EACH passage, read the context and decide: does the marked word itself, here, have the meaning "${t.meaning}"?
- "yes" only if the context clearly shows that meaning for THIS word (not for a neighbouring word, not a different word that merely looks alike).
- "no" if it has another meaning here; "unsure" if the context does not let you decide.
- For "yes", quote the exact English words of the PASSAGE (English) that render the word with that meaning (copy them exactly, 1-8 words).
${t.kind === 'alt' ? `Also decide once, overall: is "${t.meaning}" a DISTINCT meaning of the word, or only another way of saying the main meaning "${t.main}" (same sense, different wording)? Answer "distinct", "same" or "unsure".` : ''}
${art ? `\nFor passages on a page whose ArtScroll text is given below, also quote (exactly, 1-10 words) the ArtScroll English that renders the word at this place with that meaning, or null if you cannot find it.\n\n${art}\n` : ''}
PASSAGES:
${cands.map((c, i) => block(c, i, rows)).join('\n\n')}

Answer with JSON only: {${t.kind === 'alt' ? '"distinct": "distinct"|"same"|"unsure", ' : ''}"places": [{"i": 0, "verdict": "yes"|"no"|"unsure", "quote": "…"${art ? ', "artscroll": "…" | null' : ''}}, …]}`;
}
const norm = (s: string) => s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const quoteOk = (q: string | undefined, text: string) => !!q && norm(q).length > 1 && norm(text).includes(norm(q));

type Result = {
  id: string; n: number; kind: 'alt' | 'main'; meaning: string; status: 'found' | 'same' | 'not-found' | 'disputed';
  distinct?: [string?, string?]; searched: number; read: number;
  ref?: string; he?: string; hlStart?: number; hlEnd?: number; enHtml?: string; form?: string; exact?: boolean;
  quote?: string; artscroll?: string; recorded?: boolean; cited?: boolean; display?: string;
  doubt?: { ref: string; read1: string; read2: string }[];
  deep?: boolean; forms?: string[]; unread?: number;
};

async function run() {
  const rows = loadBavli();
  const byRef = new Map(rows.map((r) => [r.ref, r]));
  log(`Bavli: ${rows.length} sentences`);
  let list = targets();
  const only = (process.env.ALT_ONLY || '').trim().replace(/^deep:/, '');
  const TEST = ['a small coin', 'what is the halakhic ruling', 'how can it be that', 'Oh that', 'to vow, devote', 'debtor', 'to silence', 'behind', 'good deed', 'from the fact that'];
  if (only && only !== 'all') list = list.filter((t) => only === 'test' ? TEST.some((x) => t.meaning.startsWith(x)) && (t.kind === 'alt' || t.n === 237) : only.split(',').includes(t.id));
  log(`${list.length} meanings to search`);
  if (process.env.DRY) {
    for (const t of list) {
      const c = candidates(t, rows, byRef);
      log(t.id, t.word, `"${t.meaning}"`, 'cites', t.cites.length, 'candidates', c.length, c.slice(0, 3).map((x) => `${x.row.ref} «${x.row.he.slice(x.start, x.end)}» ${x.score}`).join(' | '));
    }
    return;
  }
  if (!KEY) throw new Error('ANTHROPIC_API_KEY missing');
  const file = path.join(RES, 'lexicon-alt.json');
  const done: Record<string, Result> = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const save = () => fs.writeFileSync(file, JSON.stringify(done, null, 1));

  for (const t of list) {
    // English words a translation may use for this meaning (so the ranking does not depend on one wording)
    const hints = jsonObj<{ words?: string[]; expressions?: string[]; forms?: string[] }>(await ask(`A Talmud word ${t.word} (main meaning "${t.main}") can mean "${t.meaning}". (1) List up to 10 English words or short phrases that an English translation of the Talmud (Koren-Steinsaltz) might use to render the word in that meaning. (2) List up to 6 typical expressions of the Babylonian Talmud (Hebrew/Aramaic, WITHOUT vowels, 2-5 words, exactly as they are written) in which the word, in any form, has that meaning.${DEEP ? ` (3) List up to 10 forms of this same word as they are actually written in the Babylonian Talmud in that meaning (WITHOUT vowels, single words, without prefixes): inflections, Aramaic or Hebrew forms, emphatic forms, verbs or nouns of the same root used in that meaning, and other spellings (for example אשתא / אישתא for אש meaning fever).` : ''} JSON only: {"words": ["…"], "expressions": ["…"]${DEEP ? ', "forms": ["…"]' : ''}}`, DEEP ? 2000 : 500, 'alt keywords', MODEL)) ?? {};
    if (DEEP && !hints.forms?.length) {
      const f = jsonObj<{ forms?: string[] }>(await ask(`Talmud word ${t.word} (main meaning "${t.main}"), in the meaning "${t.meaning}". List up to 10 forms of this same word as actually written in the Babylonian Talmud in that meaning (WITHOUT vowels, single words, without prefixes): inflections, Aramaic or Hebrew forms, emphatic forms, nouns of the same root used in that meaning, other spellings (e.g. אשתא / אישתא for אש meaning fever). JSON only: {"forms": ["…"]}`, 1500, 'alt forms', MODEL));
      hints.forms = f?.forms ?? [];
    }
    if (DEEP) log(t.id, 'keywords', (hints.words ?? []).length, 'expressions', (hints.expressions ?? []).join(' / '), 'forms', (hints.forms ?? []).join(' '));
    const exprs = (hints.expressions ?? []).map((x) => strip(x).replace(/[^א-ת ]/g, '').trim()).filter(Boolean);
    const forms = DEEP ? [...new Set([strip(t.word).replace(/[^א-ת ]/g, '').trim(), ...(hints.forms ?? []).map((x) => strip(x).replace(/[^א-ת]/g, ''))])].filter(Boolean) : [];
    const cands = candidates(t, rows, byRef, hints.words ?? [], exprs, forms);
    const r: Result = { id: t.id, n: t.n, kind: t.kind, meaning: t.meaning, status: 'not-found', searched: cands.length, read: 0, display: FORMS[t.n]?.display, ...(DEEP ? { deep: true, forms } : {}) };
    const d1: string[] = [];
    let best: { c: Cand; q1?: string; q2?: string; art?: string } | null = null;
    const doubt: Result['doubt'] = [];
    // No fixed limit: stop at the first sentence both reads confirm; otherwise read every place
    // (best clues first). Words with more than ALL_LIMIT places: every place with a clue, then stop and report.
    const clue = (c: Cand) => c.score > (RECORDED(c.row.amud) ? 2 : 0) || c.cited;
    const toRead = cands.length <= ALL_LIMIT || process.env.ALT_READ_ALL ? cands : cands.filter(clue).slice(0, COMMON_READS);
    if (toRead.length < cands.length) r.unread = cands.length - toRead.length;
    const B = 15, PAR = 4; // 4 batches read at the same time
    for (let at = 0; at < toRead.length && !best; at += B * PAR) {
      const batches = Array.from({ length: PAR }, (_, k) => toRead.slice(at + k * B, at + k * B + B)).filter((b) => b.length);
      const reads = await Promise.all(batches.map((batch) => ask(prompt(t, batch, rows, false), 2500, 'alt read 1', MODEL).then((x) => jsonObj<Read>(x))));
      for (const [bi, batch] of batches.entries()) {
        if (best) break;
        r.read += batch.length;
        const a = reads[bi];
        if (a?.distinct) d1.push(a.distinct);
        const yes = (a?.places ?? []).filter((p) => p.verdict === 'yes' && batch[p.i] && quoteOk(p.quote, plain(batch[p.i].row.en)));
        if (!yes.length) continue;
        // read 2: blind, on read 1's yes; recorded pages and the exact form first
        const pick = yes.map((p) => ({ p, c: batch[p.i] })).sort((x, y) => Number(RECORDED(y.c.row.amud)) - Number(RECORDED(x.c.row.amud)) || Number(y.c.exact) - Number(x.c.exact) || y.c.score - x.c.score).slice(0, 4);
        const b = jsonObj<Read>(await ask(prompt(t, pick.map((x) => x.c), rows, true), 2500, 'alt read 2', STRONG));
        if (b?.distinct) r.distinct = [d1[d1.length - 1], b.distinct];
        for (const [j, x] of pick.entries()) {
          const v = b?.places?.find((p) => p.i === j);
          if (v?.verdict === 'yes' && quoteOk(v.quote, plain(x.c.row.en))) {
            best = { c: x.c, q1: x.p.quote, q2: v.quote, art: v.artscroll && quoteOk(v.artscroll, artText(x.c.row.amud)) ? v.artscroll : undefined };
            break;
          }
          doubt.push({ ref: x.c.row.ref, read1: 'yes', read2: v?.verdict ?? 'no answer' });
        }
      }
    }
    if (DEEP && !best && done[t.id]?.distinct && !r.distinct) r.distinct = done[t.id].distinct;
    if (!r.distinct && d1.length) {
      r.distinct = [d1[0]];
      if (t.kind === 'alt' && d1.includes('same')) {
        // read 2 on the question alone (no place was found to show it)
        const b = jsonObj<{ distinct?: string }>(await ask(`Talmud word ${t.word}. Main meaning on the card: "${t.main}". A dictionary (${t.sources.join(', ')}) also gives: "${t.meaning}". Is "${t.meaning}" a DISTINCT meaning of the word, or only another way of saying "${t.main}" (same sense, different wording)? JSON only: {"distinct": "distinct"|"same"|"unsure"}`, 200, 'alt read 2', STRONG));
        r.distinct = [d1.includes('same') ? 'same' : d1[0], b?.distinct];
      }
    }
    const same = t.kind === 'alt' && r.distinct?.[0] === 'same' && r.distinct?.[1] === 'same';
    if (best) {
      const c = best.c;
      Object.assign(r, {
        status: same ? 'same' : 'found', ref: c.row.ref, he: c.row.he, hlStart: c.start, hlEnd: c.end, enHtml: c.row.en,
        form: c.row.he.slice(c.start, c.end), exact: c.exact, quote: best.q2 ?? best.q1, artscroll: best.art, recorded: RECORDED(c.row.amud), cited: c.cited,
      });
    } else if (same) r.status = 'same';
    else if (doubt.length) r.status = 'disputed';
    if (doubt.length) r.doubt = doubt;
    done[t.id] = r;
    save();
    log(`${t.id} ${t.word} "${t.meaning}": ${r.status}${r.ref ? ` ${r.ref} «${r.form}»${r.artscroll ? ' · ArtScroll ✓' : ''}` : ''} (${r.searched} candidates, ${r.read} read) · $${spent().toFixed(2)}`);
  }
  const s = Object.values(done);
  log(`found ${s.filter((x) => x.status === 'found').length} · same as main ${s.filter((x) => x.status === 'same').length} · disputed ${s.filter((x) => x.status === 'disputed').length} · not found ${s.filter((x) => x.status === 'not-found').length} · cost $${spent().toFixed(2)}`);
  fs.writeFileSync(path.join(RES, 'lexicon-alt-cost.json'), JSON.stringify(stepCost(), null, 1));
}
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
