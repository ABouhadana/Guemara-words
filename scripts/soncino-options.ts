// Soncino for the new senses (Handoff step 6, owner 17 Dec 2026: "did you try Soncino?"). For each sense with fewer than
// 2 families (results/options/soncino.json: the Soncino (Mercava) phrases at the sense's own places, matched by
// scripts/mercava/match_opt.py), two independent reads by two different models (READ_A, READ_B), blind to each other:
// does Soncino render the word, here, in this sense? Soncino counts as a family for a sense when both reads say AGREE at
// one place or more. Output: results/options/soncino-reads.json. Env: ANTHROPIC_API_KEY, PRIVATE_DIR, READ_A, READ_B.
import fs from 'node:fs';
import path from 'node:path';
import { PRIVATE } from './v4';

const KEY = (process.env.ANTHROPIC_API_KEY || '').trim();
const READS = [process.env.READ_A || 'claude-sonnet-5-5', process.env.READ_B || 'claude-opus-5-5'];
const PRICE: Record<string, [number, number]> = { opus: [5, 25], sonnet: [3, 15], fable: [25, 125] };
type Pl = { ref: string; word_here: string; sentence: string; status: string; soncino?: { aramaic: string; text: string }[] };
const IN = JSON.parse(fs.readFileSync(path.join(PRIVATE, 'results', 'options', 'soncino.json'), 'utf8')) as { n: string; he: string; sense: string; places: Pl[] }[];
let cost = 0;
async function ask(model: string, prompt: string): Promise<string> {
  for (let k = 1; ; k++) {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: 1500, messages: [{ role: 'user', content: prompt }] }),
    });
    if (r.ok) {
      const j = (await r.json()) as { content: { text?: string }[]; usage: { input_tokens: number; output_tokens: number } };
      const p = PRICE[Object.keys(PRICE).find((x) => model.includes(x)) ?? 'opus'];
      cost += (j.usage.input_tokens * p[0] + j.usage.output_tokens * p[1]) / 1e6;
      return j.content.map((c) => c.text ?? '').join('');
    }
    if (k >= 5) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`);
    await new Promise((res) => setTimeout(res, 8000 * k));
  }
}
// a re-run keeps the reads that gave a verdict and asks again only where a read gave none (e.g. a cut-off answer)
const OUTF = path.join(PRIVATE, 'results', 'options', 'soncino-reads.json');
type Rd = { model: string; verdict: string | null; why: string };
const PREV = new Map<string, Rd[]>();
if (fs.existsSync(OUTF)) for (const s of (JSON.parse(fs.readFileSync(OUTF, 'utf8')) as { senses: { n: string; places: { ref: string; reads: Rd[] }[] }[] }).senses) for (const p of s.places) PREV.set(`${s.n}|${p.ref}`, p.reads);
async function main() {
  const out: unknown[] = [];
  for (const s of IN) {
    const places = [];
    for (const p of s.places.filter((x) => x.status === 'ok' && x.soncino?.some((y) => y.text.trim()))) {
      const prompt = `A possible meaning of the Talmud word ${s.he} is: "${s.sense}".
Sentence (${p.ref}), the word here is ${p.word_here}:
${p.sentence}
The Soncino translation renders the phrase(s) containing it as:
${p.soncino!.filter((y) => y.text.trim()).map((y) => `- [${y.aramaic}] "${y.text}"`).join('\n')}

Does Soncino's rendering of this word, here, express this meaning (the same sense; other wording is fine)?
Answer AGREE, DIFFERS (another sense), or CANT-TELL (too loose to say), then one short reason.
Reply with this JSON first, nothing before it: {"verdict": "...", "why": "..."}`;
      const v = [];
      for (const m of READS) {
        const old = PREV.get(`${s.n}|${p.ref}`)?.find((y) => y.model === m && y.verdict);
        if (old) { v.push(old); continue; }
        const t = await ask(m, prompt);
        const x = /"verdict"\s*:\s*"([A-Z-]+)"[\s\S]*?"why"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(t);
        v.push({ model: m, verdict: x?.[1] ?? null, why: x?.[2] ?? t.slice(0, 200) });
      }
      places.push({ ref: p.ref, soncino: p.soncino, reads: v, agree: v.every((y) => y.verdict === 'AGREE') });
    }
    out.push({ n: s.n, he: s.he, sense: s.sense, places, soncinoAgrees: places.some((p) => p.agree) });
    console.log(s.n, s.sense, places.map((p) => p.reads.map((r) => r.verdict).join('/')).join(' '));
  }
  fs.writeFileSync(path.join(PRIVATE, 'results', 'options', 'soncino-reads.json'), JSON.stringify({ reads: READS, costUSD: +cost.toFixed(4), senses: out }, null, 1));
  console.log(`cost $${cost.toFixed(2)}; Soncino agrees for ${out.filter((x) => (x as { soncinoAgrees: boolean }).soncinoAgrees).length} of ${out.length}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
