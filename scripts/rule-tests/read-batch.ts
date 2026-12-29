// AI reading of all problem places with the Message Batches API (owner, 20 Dec 2026: "Run the AI reading on all 135k places
// with batch"). One model (READ_B, default Opus) at READ_EFFORT (default low) reads the Aramaic itself, same prompt as
// read-jobs.ts READ_MODE=aramaic. Batch price = half the normal price.
// READ_BATCH=submit : send every job not yet answered as one batch; writes <answers>.batch.json { id, submitted, custom ids }
// READ_BATCH=collect: if the batch has ended, download the results into the answers file (same shape as read-jobs.ts, answers [null, v])
// COST CAP (22 Dec 2026): CAP_USD (default 80) is a real cap on the whole answers file, all batches together.
//   The first submit is only a pilot (at most 5% of the jobs, 200 jobs, and its worst case must fit under the cap); after
//   collect, its REAL cost per place is known; the next submit sends only as many jobs as fit under the cap at that
//   price + 15%. So a run is: submit (pilot), collect, submit (rest), collect. A price that differs from the estimate is
//   seen after the pilot, not after the whole run.
// Files: READ_FILES="<jobs .json or .json.gz>,<answers .json>" in PRIVATE_DIR/results/rule-tests.
import fs from 'node:fs';
import { STYLE } from '../fr-style';
import path from 'node:path';
import zlib from 'node:zlib';

const PRIV = process.env.PRIVATE_DIR || '../guemara-private';
const KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const MODEL = process.env.READ_B || 'claude-opus-5-5';
const EFFORT = (process.env.READ_EFFORT || 'low').split(',').pop()!.trim() || 'low';
const ACT = process.env.READ_BATCH || 'collect';
const [RF_IN, RF_OUT] = (process.env.READ_FILES || 'ai-read-jobs-all.json.gz,ai-read-all-answers.json').split(',').map((x) => x.trim());
const DIR = path.join(PRIV, 'results', 'rule-tests');
const IN = path.join(DIR, RF_IN), OUT = path.join(DIR, RF_OUT), STATE = OUT.replace(/\.json$/, '.batch.json');
const PRICE: Record<string, [number, number]> = { 'opus-5-5': [4, 20], 'sonnet-5-5': [2, 10], 'haiku-5-5': [0.1, 0.5] };
const price = PRICE[Object.keys(PRICE).find((x) => MODEL.includes(x)) ?? 'opus-5-5'];
const H = { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
type Job = { prompt?: string; id: string; card: string; word: string; meanings: string[]; notMeanings?: string[]; note?: string; source?: string; items: { k: string; ref: string; aramaic: string; english?: string }[] };
const raw = fs.readFileSync(IN);
const jobs = (JSON.parse((IN.endsWith('.gz') ? zlib.gunzipSync(raw) : raw).toString('utf8')) as { jobs: Job[] }).jobs;
const prev = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { answers: {}, costUSD: 0 };
const answers: Record<string, [string | null, string | null]> = prev.answers;

const promptAramaic = (j: Job) => `A vocabulary card gives the Talmud word ${j.word} these meanings:
${j.meanings.map((m, i) => `${i + 1}. ${m}`).join('\n')}
${j.notMeanings?.length ? `These are NOT this card's meanings (another word with the same letters, or not kept): ${j.notMeanings.join('; ')}. A place with one of them is OTHER.\n` : ''}${j.note ? j.note + '\n' : ''}
At each place below, a word is marked ⟦ ⟧ in the Aramaic/Hebrew text of the Babylonian Talmud. Read the passage yourself
(no translation is given) and decide: is the marked word here the card's word, used in one of the card's meanings?
- SAME: yes, one of the meanings above (a nuance of it counts);
- OTHER: another meaning, or the marked letters are another word (a personal or place name, a homograph, another form with another sense);
- CANT: the passage is too short or too unclear to decide.
Reply only with JSON: [{"k": "...", "v": "SAME|OTHER|CANT"}, ...]

${JSON.stringify(j.items.map((x) => ({ k: x.k, ref: x.ref, aramaic: x.aramaic })))}`;
// READ_MODE=gtrans (owner 22 Dec 2026, Goldschmidt judge): each item is the German that an automatic aligner linked to the
// card's word in Goldschmidt's German Talmud (item.aramaic holds the German). The model translates it into English ITSELF
// (no Steinsaltz/Koren English is given) and judges it against the card's meanings. Answer: "<SAME|OTHER|CANT>|<English>".
const MODE = process.env.READ_MODE || 'aramaic';
const promptGtrans = (j: Job) => `A vocabulary card teaches the Talmud word ${j.word} with these meanings:
${j.meanings.map((m, i) => `${i + 1}. ${m}`).join('\n')}

Lazarus Goldschmidt's German translation of the Talmud was linked word by word to the Aramaic/Hebrew text by a computer.
Each item below is the German the computer linked to this word at some places. The links are not perfect: an item may hold
stray words from nearby, or miss the word.
For each item:
1. "e": translate the German into English yourself, literally (1-5 words).
2. "v": is this German the card's word used in one of the card's meanings above?
- SAME: the German translates the word in one of the meanings above (a nuance counts; ignore articles, pronouns,
  auxiliary or subjunctive verb forms and stray words that are not part of the translation of this word);
- OTHER: the German translates the word in a clearly different meaning, or as a different word with the same letters
  (a name, another root), or as part of a fixed expression that as a whole means something that is not one of the
  meanings above;
- CANT: the German does not clearly translate the word (only stray words, too vague, a small word that could fit many
  meanings). When in doubt, CANT.
Reply only with JSON: [{"k": "...", "e": "...", "v": "SAME|OTHER|CANT"}, ...]

${JSON.stringify(j.items.map((x) => ({ k: x.k, de: x.aramaic })))}`;
// READ_MODE=source (step 3, 23 Dec 2026): a published English translation of the words around the marked word is given; the
// model judges from that English. Some items are controls whose right answer is OTHER (measured in the private repo).
const promptSource = (j: Job) => `A vocabulary card gives the Talmud word ${j.word} this meaning:
${j.meanings.map((m, i) => `${i + 1}. ${m}`).join('\n')}
${j.notMeanings?.length ? `Its other meanings, or other words with the same letters, are NOT asked about here: ${j.notMeanings.join('; ')}. A place with one of them is OTHER.\n` : ''}
At each place below, the word is marked ⟦ ⟧ in the Aramaic/Hebrew, and ${j.source}'s English translation of the words around it is given.
Judging from ${j.source}'s English, not from your own translation: does it translate the marked word in the meaning asked about?
- SAME: yes, its English has that meaning at the marked word (another wording of the same meaning counts);
- OTHER: its English gives the marked word another meaning, or another word;
- CANT: its English leaves the word out, is too free, or does not cover the word. When in doubt, CANT.
Reply only with JSON: [{"k": "...", "v": "SAME|OTHER|CANT"}, ...]

${JSON.stringify(j.items.map((x) => ({ k: x.k, aramaic: x.aramaic, english: x.english })))}`;
// READ_MODE=rendering (step 3): each item is the English a computer linked to the card's word in a published translation.
const promptRendering = (j: Job) => `A vocabulary card teaches the Talmud word ${j.word} with these meanings:
${j.meanings.map((m, i) => `${i + 1}. ${m}`).join('\n')}

A published English translation was linked word by word to the Aramaic/Hebrew text by a computer. Each item below is the
English the computer linked to this word at some places. The links are not perfect: an item may hold stray words from
nearby, or miss the word.
For each item: is this English a translation of the card's word in one of the card's meanings above?
- SAME: the item clearly holds a translation of the word in one of these meanings (a nuance or another wording counts;
  ignore stray words);
- OTHER: the item clearly translates the word in a different meaning, or as a different word;
- CANT: the item does not clearly translate the word (only stray words, too vague, or a small word that could belong to
  any other word). When in doubt, CANT.
Reply only with JSON: [{"k": "...", "v": "SAME|OTHER|CANT"}, ...]

${JSON.stringify(j.items.map((x) => ({ k: x.k, english: x.aramaic })))}`;
// READ_MODE=example (step 10): would this sentence alone teach the meaning?
const promptExample = (j: Job) => `A vocabulary card for beginners in Talmud teaches the word ${j.word} with this meaning: ${j.meanings.join('; ')}
${j.notMeanings?.length ? `Its other meanings (each has its own examples) are: ${j.notMeanings.join('; ')}.\n` : ''}
Each item is a candidate example sentence: the Aramaic/Hebrew with the word marked ⟦ ⟧, and the published English.
- SAME: the marked word has exactly this meaning here, AND the English shows it with a clear word or phrase, AND a beginner can understand
  the sentence's point without reading the lines around it;
- OTHER: the marked word has another meaning here, is part of a fixed expression with its own meaning, or is part of a name;
- CANT: the meaning is right but the sentence is a poor example (the English hides the word, or it cannot be followed alone).
Reply only with JSON: [{"k": "...", "v": "SAME|OTHER|CANT"}, ...]

${JSON.stringify(j.items.map((x) => ({ k: x.k, aramaic: x.aramaic, english: x.english })))}`;
// READ_MODE=french (step 11): is this French right for the meaning, in its sentence? "e" = a better French when it is not.
const promptFrench = (j: Job) => `You check the French of a Talmud vocabulary card. Each item: the word, its English meaning, the proposed French, and one sentence with the word marked ⟦ ⟧.
${STYLE}
- SAME: the French says exactly what the English meaning says, fits the sentence, and is correct, natural French in that style;
- OTHER: it does not; then "e" is the French you would write instead.
Reply only with JSON: [{"k": "...", "e": "better French, or empty", "v": "SAME|OTHER"}, ...]

${JSON.stringify(j.items)}`;
// READ_MODE=meaning (step 8b): is the exact meaning shown at this place right? (aramaic mode accepts any meaning of the card)
const promptMeaning = (j: Job) => `A student taps the word ${j.word} at the places below in the Babylonian Talmud. The app then shows one meaning: "${j.meanings[0]}"
${j.notMeanings?.length ? `Other meanings the card has, NOT shown at these places: ${j.notMeanings.join('; ')}.\n` : ''}
The word is marked ⟦ ⟧. Read the passage yourself (no translation is given) and decide whether the meaning shown would teach the student the right thing here.
- SAME: the word has this meaning here. Person, tense, number, attached prefixes and a different English wording of the same idea do not matter;
- OTHER: the meaning shown is wrong or misleading here: the word has another meaning, is another word or part of a name, or belongs to a fixed expression in which it does not mean this;
- CANT: the passage is too short or too unclear to decide.
Reply only with JSON: [{"k": "...", "v": "SAME|OTHER|CANT"}, ...]

${JSON.stringify(j.items.map((x) => ({ k: x.k, ref: x.ref, aramaic: x.aramaic })))}`;
// READ_MODE=which (24 Dec 2026): places that an earlier sort put aside: which meaning of the card is it, if any? Answer: the number, NONE or CANT.
const promptWhich = (j: Job) => `A student taps the word ${j.word} in the Babylonian Talmud. The card can show one of these meanings:
${j.meanings.map((m, i) => `${i + 1}. ${m}`).join('\n')}

At each place below the word is marked ⟦ ⟧. Read the passage yourself (no translation is given) and decide which ONE of these meanings, if any, would teach the student the right thing here.
- the number of the meaning: the word has this meaning here. Person, tense, number, attached prefixes and a different English wording of the same idea do not matter;
- NONE: none of them is right here: the word has another meaning, is another word with the same letters or part of a name, or belongs to a fixed expression in which it means none of these;
- CANT: the passage is too short or too unclear to decide. When in doubt between a number and NONE, CANT.
Reply only with JSON: [{"k": "...", "v": "<number>|NONE|CANT"}, ...]

${JSON.stringify(j.items.map((x) => ({ k: x.k, ref: x.ref, aramaic: x.aramaic })))}`;
// READ_MODE=free (25 Dec 2026): the whole question is in the job itself (written in the private repo); the reply is a JSON list of objects with "k". Answer kept: the object without k, as JSON text.
const promptFree = (j: Job) => `${j.prompt}\nReply only with the JSON list, nothing before or after it.\n\n${JSON.stringify(j.items)}`;
const parseFree = (t: string) => {
  const a = t.indexOf('['), z = t.lastIndexOf(']');
  let l: Record<string, unknown>[] = [];
  try { l = JSON.parse(t.slice(a, z + 1)); } catch { for (const m of t.matchAll(/\{[^{}]*\}/g)) { try { l.push(JSON.parse(m[0])); } catch { /* unreadable: asked again */ } } }
  return new Map((Array.isArray(l) ? l : []).filter((o) => o && typeof o.k === 'string').map((o) => { const { k, ...rest } = o; return [k as string, JSON.stringify(rest)]; }));
};
const parseWhich = (t: string) => new Map([...t.matchAll(/"k"\s*:\s*"([^"]+)"\s*,\s*"v"\s*:\s*"?(\d+|NONE|CANT)"?/g)].map((m) => [m[1], m[2]]));
const parseGtrans = (t: string) => new Map([...t.matchAll(/"k"\s*:\s*"([^"]+)"\s*,\s*"e"\s*:\s*"((?:[^"\\]|\\.)*)"\s*,\s*"v"\s*:\s*"(SAME|OTHER|CANT)"/g)].map((m) => [m[1], `${m[3]}|${m[2]}`]));
const parse = (t: string) => (MODE === 'free' ? parseFree(t) : MODE === 'which' ? parseWhich(t) : MODE === 'gtrans' || MODE === 'french' ? parseGtrans(t) : new Map([...t.matchAll(/"k"\s*:\s*"([^"]+)"\s*,\s*"v"\s*:\s*"(SAME|OTHER|CANT)"/g)].map((m) => [m[1], m[2]])));
const save = (cost: number, extra = {}) =>
  fs.writeFileSync(OUT, JSON.stringify({ model_a: null, model_b: MODEL, effort: [null, EFFORT], batch: true, costUSD: +cost.toFixed(4), ...extra, answers }));

async function api(url: string, init: RequestInit = {}) {
  for (let t = 1; ; t++) {
    const r = await fetch(url, { ...init, headers: H });
    if (r.ok) return r;
    if (t >= 5 || (r.status < 500 && r.status !== 429)) throw new Error(`${r.status} ${(await r.text()).slice(0, 300)}`);
    await new Promise((s) => setTimeout(s, 5000 * t));
  }
}

const CAP = Number(process.env.CAP_USD || 80);
type State = { id: string; submitted: string; model: string; effort: string; jobs: number; places: number; collected?: string; cost?: number; earlier?: State[] };
const MAXTOK = MODE === 'gtrans' || MODE === 'free' ? 16000 : 8000;
const PROMPTS: Record<string, (j: Job) => string> = { aramaic: promptAramaic, gtrans: promptGtrans, source: promptSource, rendering: promptRendering, example: promptExample, french: promptFrench, meaning: promptMeaning, which: promptWhich, free: promptFree };
if (!PROMPTS[MODE]) throw new Error(`READ_MODE ${MODE} is not a batch mode`);
const promptOf = PROMPTS[MODE];
// the most one job can cost: one token for every byte of the prompt, and the whole answer limit
const worst = (j: Job) => ((Buffer.byteLength(promptOf(j)) * price[0] + MAXTOK * price[1]) / 1e6) * 0.5;

async function submit() {
  const last: State | null = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : null;
  if (last && !last.collected) throw new Error(`batch ${last.id} is not collected yet (${STATE}); run collect first`);
  if (!Number.isFinite(CAP) || CAP <= 0) throw new Error(`CAP_USD is not a positive number: ${process.env.CAP_USD}`);
  const all = jobs.map((j, i) => ({ j, cid: `j${i}` })).filter(({ j }) => j.items.some((x) => !answers[x.k]));
  if (!all.length) { console.log('nothing left to read'); return; }
  const spent = prev.costUSD || 0, room = CAP - spent;
  const done = [last, ...(last?.earlier ?? [])].filter((b): b is State => !!b && b.cost !== undefined && b.model === MODEL && b.effort === EFFORT);
  const donePlaces = done.reduce((n, b) => n + b.places, 0), rate = donePlaces ? (done.reduce((n, b) => n + b.cost!, 0) / donePlaces) * 1.15 : 0;
  const limit = rate ? Infinity : Math.min(200, Math.max(1, Math.ceil(all.length * 0.05)));
  const todo: typeof all = []; let expect = 0;
  for (const x of all) {
    const c = rate ? rate * x.j.items.length : worst(x.j);
    if (todo.length >= limit || expect + c > room) break;
    todo.push(x); expect += c;
  }
  const places = todo.reduce((n, { j }) => n + j.items.length, 0);
  const left = all.reduce((n, { j }) => n + j.items.length, 0);
  console.log(`${jobs.length} jobs, ${all.length} unread (${left} places); ${MODEL} effort ${EFFORT}; spent $${spent.toFixed(2)} of cap $${CAP}`);
  console.log(rate ? `real price so far +15%: $${(rate * 1000).toFixed(3)} per 1,000 places; everything left would cost about $${(rate * left).toFixed(2)}` : 'pilot: no real price known yet');
  if (!todo.length) throw new Error('the cap leaves no room for another job: nothing sent');
  console.log(`sending ${todo.length} jobs, ${places} places, at most about $${expect.toFixed(2)}${todo.length < all.length ? ` (${all.length - todo.length} jobs wait: collect, then submit again)` : ''}`);
  const requests = todo.map(({ j, cid }) => ({
    custom_id: cid,
    params: { model: MODEL, max_tokens: MAXTOK, output_config: { effort: EFFORT }, messages: [{ role: 'user', content: promptOf(j) }] },
  }));
  const r = await api('https://api.anthropic.com/v1/messages/batches', { method: 'POST', body: JSON.stringify({ requests }) });
  const b = (await r.json()) as { id: string; processing_status: string };
  fs.writeFileSync(STATE, JSON.stringify({ id: b.id, submitted: new Date().toISOString(), model: MODEL, effort: EFFORT, jobs: todo.length, places, earlier: last ? [{ ...last, earlier: undefined }, ...(last.earlier ?? [])] : [] }));
  console.log(`submitted batch ${b.id} (${b.processing_status})`);
}

async function collect() {
  const st = JSON.parse(fs.readFileSync(STATE, 'utf8')) as State;
  if (st.collected) { console.log(`batch ${st.id} was already collected`); return; }   // never count its cost twice
  const b = (await (await api(`https://api.anthropic.com/v1/messages/batches/${st.id}`)).json()) as {
    processing_status: string; request_counts: Record<string, number>; results_url: string | null };
  console.log(`batch ${st.id}: ${b.processing_status}`, JSON.stringify(b.request_counts));
  if (b.processing_status !== 'ended' || !b.results_url) return;
  const text = await (await api(b.results_url)).text();
  let cost = prev.costUSD || 0, ok = 0, bad = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const r = JSON.parse(line) as { custom_id: string; result: { type: string; message?: { content: { text?: string }[]; usage: { input_tokens: number; output_tokens: number } } } };
    const j = jobs[Number(r.custom_id.slice(1))];
    if (r.result.type !== 'succeeded' || !r.result.message) { bad++; continue; }
    const m = r.result.message;
    cost += ((m.usage.input_tokens * price[0] + m.usage.output_tokens * price[1]) / 1e6) * 0.5;
    const got = parse(m.content.map((c) => c.text ?? '').join(''));
    for (const x of j.items) answers[x.k] = [null, got.get(x.k) ?? null];
    ok++;
  }
  save(cost, { batch_id: st.id });
  fs.writeFileSync(STATE, JSON.stringify({ ...st, collected: new Date().toISOString(), cost: +(cost - (prev.costUSD || 0)).toFixed(4), succeeded: ok, failed: bad }));
  console.log(`collected: ${ok} jobs ok, ${bad} failed, ${Object.keys(answers).length} places answered, cost $${cost.toFixed(2)}`);
}

// READ_BATCH=direct (owner 28 Dec 2026, when the batch queue is too slow): cancels the waiting batch, keeps every answer it already gave (they are paid),
// then reads the rest with the normal service at the normal price (twice the batch price). Same prompts, same cap.
async function direct() {
  const last: State | null = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : null;
  if (last && !last.collected) {
    const url = `https://api.anthropic.com/v1/messages/batches/${last.id}`;
    let b = (await (await api(url)).json()) as { processing_status: string };
    if (b.processing_status === 'in_progress') { await api(`${url}/cancel`, { method: 'POST' }); console.log(`batch ${last.id}: cancel asked`); }
    for (let t = 0; t < 40 && b.processing_status !== 'ended'; t++) { await new Promise((s) => setTimeout(s, 10000)); b = (await (await api(url)).json()) as { processing_status: string }; }
    if (b.processing_status !== 'ended') throw new Error(`batch ${last.id} is still ${b.processing_status}: nothing sent`);
    await collect();
  }
  const now: { costUSD: number } = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { costUSD: 0 };
  const start = now.costUSD || 0, todo = jobs.filter((j) => j.items.some((x) => !answers[x.k]));
  let cost = start, ok = 0, bad = 0, next = 0, busy = 0, run = 0;
  console.log(`direct: ${todo.length} jobs to read, spent $${start.toFixed(2)} of cap $${CAP}`);
  const worker = async () => {
    while (next < todo.length) {
      const j = todo[next++], w = worst(j) * 2;
      while (run > 0 && cost + busy + w > CAP) await new Promise((s) => setTimeout(s, 300));   // 29 Dec: wait for the reserve of the running jobs, do not skip
      if (cost + busy + w > CAP) { bad++; continue; }
      busy += w; run++;
      try {
        const m = (await (await api('https://api.anthropic.com/v1/messages', { method: 'POST', body: JSON.stringify({ model: MODEL, max_tokens: MAXTOK, output_config: { effort: EFFORT }, messages: [{ role: 'user', content: promptOf(j) }] }) })).json()) as { content: { text?: string }[]; usage: { input_tokens: number; output_tokens: number } };
        cost += (m.usage.input_tokens * price[0] + m.usage.output_tokens * price[1]) / 1e6;
        const got = parse(m.content.map((c) => c.text ?? '').join(''));
        for (const x of j.items) answers[x.k] = [null, got.get(x.k) ?? null];
        ok++;
      } catch (e) { bad++; console.log(`job ${j.id}: ${(e as Error).message.slice(0, 200)}`); }
      busy = --run ? busy - w : 0;
    }
  };
  const at = new Date().toISOString();
  await Promise.all(Array.from({ length: 6 }, worker));
  save(cost, { direct: true });
  const before: State | null = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : null;
  fs.writeFileSync(STATE, JSON.stringify({ id: 'direct', submitted: at, model: MODEL, effort: EFFORT, jobs: ok, places: todo.reduce((n, j) => n + j.items.length, 0), collected: new Date().toISOString(), cost: +(cost - start).toFixed(4), succeeded: ok, failed: bad, earlier: before ? [{ ...before, earlier: undefined }, ...(before.earlier ?? [])] : [] }));
  console.log(`direct: ${ok} jobs ok, ${bad} not read, cost $${(cost - start).toFixed(4)}`);
}

(ACT === 'submit' ? submit() : ACT === 'direct' ? direct() : collect()).catch((e) => { console.error(e); process.exit(1); });
