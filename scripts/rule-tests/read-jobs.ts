// Rule test, paid reads (owner, 18 Dec 2026; METHOD.md): where the free checks cannot decide a place that a rule adds or
// removes, two models read Soncino's English at that place, blind to each other, like the earlier Soncino reads.
// Input : PRIVATE_DIR/results/rule-tests/read-jobs.json  { jobs: [{ id, card, meanings: [..], items: [{ k, ref, aramaic, soncino }] }] }
//         (prepared without cost by scripts/rule-tests/read_jobs.py in the private repo: one job = one card, up to 25 places)
// Output: PRIVATE_DIR/results/rule-tests/read-answers.json  { model_a, model_b, costUSD, answers: { "<k>": [a, b] } }
//         a, b = "SAME" (one of the card's meanings), "OTHER" (another meaning or another word), "CANT" (cannot tell)
// Env: ANTHROPIC_API_KEY, PRIVATE_DIR, READ_A, READ_B (models), CAP_USD (stops cleanly before spending more).
import fs from 'node:fs';
import path from 'node:path';

const PRIV = process.env.PRIVATE_DIR || '../guemara-private';
const KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const A = process.env.READ_A || 'claude-sonnet-5-5';
const B = process.env.READ_B || 'claude-opus-5-5';
const CAP = Number(process.env.CAP_USD || 400);
// Prices per million tokens (input, output): current models first (checked 20 Dec 2026), older ones as before.
const PRICE: Record<string, [number, number]> = { 'opus-5-5': [4, 20], 'sonnet-5-5': [2, 10], 'haiku-5-5': [0.1, 0.5], opus: [15, 75], sonnet: [3, 15], haiku: [1, 5] };
const price = (m: string) => PRICE[Object.keys(PRICE).find((x) => m.includes(x)) ?? 'sonnet'];
// READ_MODE=aramaic (owner 20 Dec 2026, AI reliability test): no translation is given; the model reads the Aramaic itself.
const MODE = process.env.READ_MODE || 'soncino';
// READ_FILES = "<jobs file>,<answers file>" in results/rule-tests (empty = the defaults below).
// READ_EFFORT = "<effort A>,<effort B>" (low | medium | high; empty = the model's default).
const [RF_IN, RF_OUT] = (process.env.READ_FILES || '').split(',').map((x) => x.trim());
const [EFF_A, EFF_B] = (process.env.READ_EFFORT || '').split(',').map((x) => x.trim());
const IN = path.join(PRIV, 'results', 'rule-tests', RF_IN || (MODE === 'aramaic' ? 'ai-read-jobs.json' : 'read-jobs.json'));
const OUT = path.join(PRIV, 'results', 'rule-tests', RF_OUT || (MODE === 'aramaic' ? 'ai-read-answers.json' : 'read-answers.json'));
type Job = { id: string; card: string; word: string; meanings: string[]; items: { k: string; ref: string; aramaic: string; soncino?: string; steinsaltz?: string }[] };
const jobs = (JSON.parse(fs.readFileSync(IN, 'utf8')) as { jobs: Job[] }).jobs;
const prev = fs.existsSync(OUT) ? (JSON.parse(fs.readFileSync(OUT, 'utf8')) as { answers: Record<string, [string | null, string | null]>; costUSD: number }) : { answers: {}, costUSD: 0 };
const answers = prev.answers;
let cost = prev.costUSD;

async function ask(model: string, prompt: string, effort?: string): Promise<string> {
  for (let t = 1; ; t++) {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: MODE === 'aramaic' || MODE === 'wording' || MODE === 'wording2' ? 8000 : 1500, messages: [{ role: 'user', content: prompt }], ...(effort ? { output_config: { effort } } : {}) }),
    });
    if (r.ok) {
      const j = (await r.json()) as { content: { text?: string }[]; usage: { input_tokens: number; output_tokens: number } };
      const p = price(model);
      cost += (j.usage.input_tokens * p[0] + j.usage.output_tokens * p[1]) / 1e6;
      return j.content.map((c) => c.text ?? '').join('');
    }
    if (t >= 5 || (r.status < 500 && r.status !== 429)) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
    await new Promise((s) => setTimeout(s, 5000 * t));
  }
}
const promptOf = (j: Job) => `A vocabulary card gives the Talmud word ${j.word} these meanings:
${j.meanings.map((m, i) => `${i + 1}. ${m}`).join('\n')}

At each place below, the word is marked ⟦ ⟧ in the Aramaic, and the Soncino translation of the words around it is given.
Judging from the Soncino English, is the marked word here the card's word in one of the card's meanings?
- SAME: yes, one of the meanings above (a nuance of it counts);
- OTHER: another meaning, or the marked letters are another word (a name, a homograph);
- CANT: the English is too loose or does not cover the word.
Reply only with JSON: [{"k": "...", "v": "SAME|OTHER|CANT"}, ...]

${JSON.stringify(j.items.map((x) => ({ k: x.k, ref: x.ref, aramaic: x.aramaic, soncino: x.soncino })))}`;
const promptAramaic = (j: Job) => `A vocabulary card gives the Talmud word ${j.word} these meanings:
${j.meanings.map((m, i) => `${i + 1}. ${m}`).join('\n')}

At each place below, a word is marked ⟦ ⟧ in the Aramaic/Hebrew text of the Babylonian Talmud. Read the passage yourself
(no translation is given) and decide: is the marked word here the card's word, used in one of the card's meanings?
- SAME: yes, one of the meanings above (a nuance of it counts);
- OTHER: another meaning, or the marked letters are another word (a personal or place name, a homograph, another form with another sense);
- CANT: the passage is too short or too unclear to decide.
Reply only with JSON: [{"k": "...", "v": "SAME|OTHER|CANT"}, ...]

${JSON.stringify(j.items.map((x) => ({ k: x.k, ref: x.ref, aramaic: x.aramaic })))}`;
// READ_MODE=sameword (owner 20 Dec 2026): an alternate meaning stays on a card only if it is the SAME word as the card's
// word (another form or sense of it); a different word with the same letters (another root or vocalization) needs its own card.
const promptSameWord = (j: Job) => `A vocabulary card teaches the Talmud word ${j.word}, main meaning: "${j.meanings[0]}".
The card also lists the alternate meanings below, each with one passage where the word (marked ⟦ ⟧) has that meaning.
For each alternate meaning decide:
- SAME: it is the same word as the card's word (same root and word; another form, construction or sense of it counts);
- OTHER: it is a different word that only shares the letters (another root, another vocalization giving another word,
  a name, or the card's letters inside another word);
- CANT: cannot tell.
Reply only with JSON: [{"k": "...", "v": "SAME|OTHER|CANT"}, ...]

${JSON.stringify(j.items.map((x) => ({ k: x.k, passage: x.aramaic, ref: x.ref, info: x.soncino })))}`;
// READ_MODE=prefixword (owner 20 Dec 2026): is a prefixed form (ב כ ל מ ה ש + the card word) just the card word with the
// prefix's ordinary sense, or a fixed word a student learns on its own (like לָמָּה "why" from מָה, כַּמָּה "how much")?
const promptPrefixWord = (j: Job) => `A vocabulary card teaches the Talmud word ${j.word}, meaning: "${j.meanings[0]}".
Below are forms of this word with a prefix letter (ב in/with, כ as/like, ל to/for, מ from, ה the, ש that). Each item gives
the form and a few passages where it occurs (marked ⟦ ⟧). For each item decide:
- SAME: the form is simply the card's word plus the ordinary sense of the prefix; a student who knows the card's word and the
  prefix understands it (e.g. בַּתּוֹרָה "in the Torah", שֶׁלֹּא "that ... not", לְרַבִּי "to Rabbi");
- OTHER: the form is a fixed word or expression with its own meaning that a student learns as a separate vocabulary item,
  not obvious from the parts (e.g. לָמָּה "why" from מָה, כַּמָּה "how much" from מָה);
- CANT: cannot tell.
Reply only with JSON: [{"k": "...", "v": "SAME|OTHER|CANT"}, ...]

${JSON.stringify(j.items.map((x) => ({ k: x.k, form: x.ref, passages: x.aramaic })))}`;
// READ_MODE=wording (owner 21 Dec 2026): is the card's main meaning, AS WORDED, the right English for the word at its
// main-meaning places, and what English would be most precise there? Answer per place: "<EXACT|CLOSE|OTHER|CANT>|<wording>".
// READ_B=none reads with one model only.
const promptWording = (j: Job) => `A vocabulary card for students of the Babylonian Talmud gives the word ${j.word} the main English meaning: "${j.meanings[0]}".
At each place below the word is marked ⟦ ⟧ in the Aramaic/Hebrew, with the Steinsaltz and/or Soncino English of the passage when available.
Read the passage and decide how well the card's English, exactly as worded, translates the marked word HERE:
- EXACT: the card's wording is a precise translation here;
- CLOSE: same sense, but another short English wording would be clearly more precise here (e.g. "even if" vs "even though",
  "our Mishna" vs "the Mishna");
- OTHER: the word here has another sense (or is another word);
- CANT: cannot tell.
Also give "w": the most precise short English (1-4 words) for the marked word at this place.
Reply only with JSON: [{"k": "...", "v": "EXACT|CLOSE|OTHER|CANT", "w": "..."}, ...]

${JSON.stringify(j.items.map((x) => ({ k: x.k, aramaic: x.aramaic, steinsaltz: x.steinsaltz, soncino: x.soncino })))}`;
// READ_MODE=wording2 (owner 21 Dec 2026): the wording prompt without any example from our cards (the first prompt used
// cards 59 and 33 as its examples, so those two catches were not independent). Same answers and parser as wording.
const promptWording2 = (j: Job) => promptWording(j).replace(/ \(e\.g\. "even if" vs "even though",\n  "our Mishna" vs "the Mishna"\)/, '');
const parseWording = (t: string) => new Map([...t.matchAll(/"k"\s*:\s*"([^"]+)"\s*,\s*"v"\s*:\s*"(EXACT|CLOSE|OTHER|CANT)"\s*,\s*"w"\s*:\s*"([^"]*)"/g)].map((m) => [m[1], `${m[2]}|${m[3]}`]));
// READ_MODE=synonym (owner 21 Dec 2026): for a card whose wording check found another wording B at 30%+ of its places,
// can B replace the card's wording A at those places without changing what the passage says? Blind: no example from our
// cards. One item per card; "aramaic" holds the places as JSON. Answer: "<SAME|OTHER|CANT>|<reason>" (SAME = same meaning).
const promptSynonym = (j: Job) => `A vocabulary card for students of the Babylonian Talmud gives the word ${j.word} the English meaning A: "${j.meanings[0]}".
At the places below, a reader suggested wording B instead: "${j.meanings[1]}". The word is marked ⟦ ⟧ in the Aramaic/Hebrew,
with the Steinsaltz and/or Soncino English when available.
Question: at these places, can wording B replace wording A without changing what the passage says, in law or in logic?
Judge the meaning, not the style. If a student who learned A would understand these passages differently, in any way,
from a student who learned B, the meanings are different.
- SAME: A and B have the same meaning here; B is only another wording;
- OTHER: A and B have different meanings here;
- CANT: cannot tell.
Reply only with JSON: [{"k": "...", "v": "SAME|OTHER|CANT", "r": "<one short sentence: why>"}]

${JSON.stringify(j.items.map((x) => ({ k: x.k, places: JSON.parse(x.aramaic) })))}`;
const parseSynonym = (t: string) => new Map([...t.matchAll(/"k"\s*:\s*"([^"]+)"\s*,\s*"v"\s*:\s*"(SAME|OTHER|CANT)"\s*,\s*"r"\s*:\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => [m[1], `${m[2]}|${m[3]}`]));
const parse = (t: string) => new Map([...t.matchAll(/"k"\s*:\s*"([^"]+)"\s*,\s*"v"\s*:\s*"(SAME|OTHER|CANT)"/g)].map((m) => [m[1], m[2]]));

async function main() {
  const todo = jobs.filter((j) => j.items.some((x) => !answers[x.k]));
  console.log(`${jobs.length} jobs, ${todo.length} to read, ${todo.reduce((n, j) => n + j.items.length, 0)} places; models ${A} + ${B}; cap $${CAP}`);
  let i = 0;
  const worker = async () => {
    while (i < todo.length) {
      if (cost >= CAP) return;
      const j = todo[i++];
      const p = MODE === 'aramaic' ? promptAramaic(j) : MODE === 'sameword' ? promptSameWord(j) : MODE === 'prefixword' ? promptPrefixWord(j) : MODE === 'wording' ? promptWording(j) : MODE === 'wording2' ? promptWording2(j) : MODE === 'synonym' ? promptSynonym(j) : promptOf(j);
      const [ta, tb] = await Promise.all([ask(A, p, EFF_A), B === 'none' ? Promise.resolve('') : ask(B, p, EFF_B)]).catch((e) => { console.log(j.id, String(e)); return ['', '']; });
      const pf = MODE === 'wording' || MODE === 'wording2' ? parseWording : MODE === 'synonym' ? parseSynonym : parse;
      const ma = pf(ta), mb = pf(tb);
      for (const x of j.items) answers[x.k] = [ma.get(x.k) ?? null, mb.get(x.k) ?? null];
    }
  };
  const save = () => fs.writeFileSync(OUT, JSON.stringify({ model_a: A, model_b: B, effort: [EFF_A || null, EFF_B || null], costUSD: +cost.toFixed(4), answers }));
  const timer = setInterval(save, 30000);
  await Promise.all(Array.from({ length: 8 }, worker));
  clearInterval(timer);
  save();
  console.log(`done: ${Object.keys(answers).length} places read, cost $${cost.toFixed(2)}${cost >= CAP ? ' (cap reached)' : ''}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
