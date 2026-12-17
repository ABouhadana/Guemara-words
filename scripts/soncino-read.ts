// Soncino second read (Handoff step 2, owner 17 Dec 2026): the method reads each Soncino (Mercava) phrase twice,
// independently. The first read of the 5 cards 170, 240, 363, 418, 480 (17 Dec) was done in chat; this is the second,
// by a model through the API, blind to the first. Input: PRIVATE_DIR/results/mercava-soncino-5.json
// ({ "<n>": [{ ref, word, soncino, lit }] }) and the card meanings below. Output: results/mercava-soncino-5-readB.json.
// Env: ANTHROPIC_API_KEY, PRIVATE_DIR, CLAUDE_MODEL.
import fs from 'node:fs';
import path from 'node:path';
import { PRIVATE } from './v4';

const KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
const CARD: Record<string, string> = { '170': 'We read; study', '240': 'Inference from wording', '363': 'Unintended consequence', '418': 'Court ruling', '480': 'Support; corroboration' };
const IN = JSON.parse(fs.readFileSync(path.join(PRIVATE, 'results', 'mercava-soncino-5.json'), 'utf8')) as Record<string, { ref: string; word: string; soncino: string | null; lit: string | null }[]>;

async function ask(prompt: string): Promise<{ text: string; inTok: number; outTok: number }> {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: 400, messages: [{ role: 'user', content: prompt }] }),
  });
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
  const j = (await r.json()) as { content: { text?: string }[]; usage: { input_tokens: number; output_tokens: number } };
  return { text: j.content.map((c) => c.text ?? '').join(''), inTok: j.usage.input_tokens, outTok: j.usage.output_tokens };
}
async function main() {
  const out: Record<string, unknown[]> = {};
  let inTok = 0, outTok = 0;
  for (const [n, places] of Object.entries(IN)) {
    out[n] = [];
    for (const p of places) {
      const prompt = `A vocabulary card gives the Talmud word ${p.word} the meaning "${CARD[n]}".
At ${p.ref}, the Soncino translation renders the phrase containing it as:
"${p.soncino ?? ''}"
(its literal part, without the translator's additions: "${p.lit ?? ''}")

Does the Soncino rendering of this word, here, express the card's meaning?
Answer AGREE (same sense), DIFFERS (another sense), or CANT-TELL (the rendering is too loose to say), then one short reason.
Reply only with JSON: {"verdict": "...", "why": "..."}`;
      const a = await ask(prompt);
      inTok += a.inTok; outTok += a.outTok;
      const m = /"verdict"\s*:\s*"([A-Z-]+)"[\s\S]*?"why"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(a.text);
      out[n].push({ ref: p.ref, word: p.word, soncino: p.soncino, verdict: m?.[1] ?? null, why: m?.[2] ?? a.text.slice(0, 200) });
    }
  }
  const cost = (inTok * 3 + outTok * 15) / 1e6;
  fs.writeFileSync(path.join(PRIVATE, 'results', 'mercava-soncino-5-readB.json'), JSON.stringify({ model: MODEL, costUSD: +cost.toFixed(4), words: out }, null, 1));
  console.log(JSON.stringify({ model: MODEL, cost, words: Object.fromEntries(Object.entries(out).map(([n, v]) => [n, (v as { verdict: string }[]).map((x) => x.verdict)])) }));
}
main().catch((e) => { console.error(e); process.exit(1); });
