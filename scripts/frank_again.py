#!/usr/bin/env python3
"""A second full reading of Frank's Practical Talmud Dictionary (28 Dec 2026), to repair the private index: entries that lost
their English, headwords and numbered meanings that are missing. It only reads and saves; the comparison is made in the private repo.

One question per printed column: the column in overlapping strips at a readable size, sent with the Message Batches API (half price).
Private output: frank/again.json {"pages": {"12|0": {"entries": [...], "in": tokens, "out": tokens}}, "batches": [...], "costUSD": n}
A column already read is never sent again. CAP_USD stops before a batch that could pass the cap.

Env: ANTHROPIC_API_KEY, PRIVATE_DIR, FRANK_PAGES ("again:1-266"), JUDGE_MODEL, CAP_USD (30), FRANK_DIRECT=1 (normal service, for a test of a few pages)
"""
import base64, io, json, os, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
os.environ['FRANK_PAGES'] = os.environ.get('FRANK_PAGES', '1-266').replace('again:', '')
THIRD = os.environ['FRANK_PAGES'] == 'third'      # another model reads, blind, the columns listed in results/process/frank-third.txt
if THIRD:
    os.environ['FRANK_PAGES'] = '1-266'
DIRECT = os.environ['FRANK_PAGES'].startswith('direct:') or bool(os.environ.get('FRANK_DIRECT')) or THIRD; os.environ['FRANK_PAGES'] = os.environ['FRANK_PAGES'].replace('direct:', '')
import frank_index as F
from PIL import Image

OUT = os.path.join(F.PRIVATE, 'frank', 'again-c.json' if THIRD else 'again.json')
MODEL = F.MODEL if THIRD else F.JUDGE
ONLY = set(open(os.path.join(F.PRIVATE, 'results', 'process', 'frank-third.txt')).read().split(',')) if THIRD else None
CAP = float(os.environ.get('CAP_USD') or 30)
API = 'https://api.anthropic.com/v1/messages'
HEAD = {'x-api-key': F.KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json'}
IN, OUTP = (2 / 1e6, 10 / 1e6) if 'sonnet' in MODEL else (4 / 1e6, 20 / 1e6)          # normal price; a batch costs half
WIDTH, STRIP, LAP = 900, 1150, 170    # pixels after scaling

PROMPT = """These images are ONE printed column of Frank, "The Practical Talmud Dictionary", cut into strips from top to bottom. The strips overlap a little, so a few lines appear twice.
Each entry begins with a headword in large bold Hebrew/Aramaic type at the right, then a grammar note, then the meaning(s) in bold English (often with a Hebrew equivalent), sometimes numbered (1), (2), ..., then explanations and quotations in ordinary type. Some entries only say SEE another entry.
Transcribe EVERY entry whose headword stands in this column, from top to bottom, each one once. Miss none: short entries, "SEE" entries and entries that begin with a prefix or a hyphen count too. Skip the text above the first headword (it belongs to an earlier entry).
For each entry:
- "head": the bold headword line exactly as printed, with every vowel, dagesh, *, superscript number and slash;
- "senses": EVERY meaning of the entry, all the numbers, also those far below in a long entry: {"n": its number or 1, "en": the bold English exactly as printed, "he": the Hebrew equivalent or null}. If the entry has no bold English of its own, give an empty list. If a yellow comment bubble hides the English, write "en": "HIDDEN";
- "see": the SEE references exactly, or [];
- "explanation": the first sentence of the explanation in ordinary English type, or null;
- "cut": true if the entry seems to go on after the end of this column.
Copy only what is printed. Never complete an entry from your own knowledge.
Reply only with a JSON array: [{"head": "...", "senses": [{"n": 1, "en": "...", "he": "..."}], "see": [], "explanation": null, "cut": false}]"""


def parts(p, col):
    img = Image.open(os.path.join(F.HIRES_DIR, f'p{p:03d}.png')).convert('RGB')
    x0, x1 = F.columns(img)[col]
    t = img.crop((x0, 0, x1, img.size[1]))
    s = WIDTH / t.width
    t = t.resize((WIDTH, int(t.height * s)), Image.LANCZOS)
    out, y = [], 0
    while True:
        b = io.BytesIO()
        t.crop((0, y, WIDTH, min(t.height, y + STRIP))).save(b, 'JPEG', quality=88)
        out.append({'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/jpeg', 'data': base64.b64encode(b.getvalue()).decode()}})
        if y + STRIP >= t.height:
            return out + [{'type': 'text', 'text': PROMPT}]
        y += STRIP - LAP


def params(p, col):
    return {'model': MODEL, 'max_tokens': 16000, 'output_config': {'effort': 'low'}, 'messages': [{'role': 'user', 'content': parts(p, col)}]}


def call(url, body=None, raw=False):
    for i in range(1, 6):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None, headers=HEAD), timeout=600) as r:
                return r.read().decode() if raw else json.load(r)
        except Exception as e:
            if getattr(e, 'code', 0) in (400, 401, 403, 404, 413) or i == 5:
                print(getattr(e, 'read', lambda: b'')()[:500])
                raise
            time.sleep(10 * i)


def main():
    S = json.load(open(OUT)) if os.path.exists(OUT) else {'pages': {}, 'batches': [], 'costUSD': 0}
    save = lambda: json.dump(S, open(OUT, 'w'), ensure_ascii=False, indent=0)

    def take(key, m, share):
        text = ''.join(c.get('text', '') for c in m['content'])
        u = m['usage']
        S['costUSD'] = round(S['costUSD'] + (u['input_tokens'] * IN + u['output_tokens'] * OUTP) * share, 4)
        a = F.json_array(text)
        if a and m.get('stop_reason') != 'max_tokens':
            S['pages'][key] = {'entries': a, 'in': u['input_tokens'], 'out': u['output_tokens']}
        else:
            print('not readable', key, m.get('stop_reason'), text[:200])

    def collect(minutes):
        for b in S['batches']:
            if b.get('done'):
                continue
            for _ in range(minutes):
                d = call(f"{API}/batches/{b['id']}")
                if d['processing_status'] == 'ended':
                    break
                time.sleep(60)
            else:
                F.log('still running', b['id'], d['request_counts'])
                continue
            for line in call(d['results_url'], raw=True).splitlines():
                x = json.loads(line)
                if x['result']['type'] == 'succeeded':
                    take(x['custom_id'].replace('_', '|'), x['result']['message'], .5)
                else:
                    print(x['custom_id'], str(x['result'])[:300])
            b['done'] = True
            save()

    collect(1)
    wait = {k for b in S['batches'] if not b.get('done') for k in b['keys']}
    todo = [(p, c) for p in F.page_range() for c in (0, 1) if os.path.exists(os.path.join(F.HIRES_DIR, f'p{p:03d}.png')) and f'{p}|{c}' not in S['pages'] and f'{p}|{c}' not in wait and (ONLY is None or f'{p}|{c}' in ONLY)]
    F.log('columns to read', len(todo), 'cost so far', S['costUSD'])
    if DIRECT:
        with ThreadPoolExecutor(8) as ex:
            for (p, c), m in zip(todo, ex.map(lambda x: call(API, params(*x)), todo)):
                take(f'{p}|{c}', m, 1)
        save()
    else:
        n = len(S['pages'])
        each = S['costUSD'] / n if n else .06            # the real price of the columns read before (at the normal price: on the safe side)
        if S['costUSD'] + each * len(todo) > CAP:
            sys.exit(f'would pass the cap: {len(todo)} columns at {each:.3f}')
        with ThreadPoolExecutor(4) as ex:
            for i in range(0, len(todo), 80):
                l = todo[i:i + 80]
                body = {'requests': [{'custom_id': f'{p}_{c}', 'params': q} for (p, c), q in zip(l, ex.map(lambda x: params(*x), l))]}
                d = call(f'{API}/batches', body)
                S['batches'].append({'id': d['id'], 'keys': [f'{p}|{c}' for p, c in l]})
                save()
                F.log('sent', d['id'], len(l))
        collect(45)
    save()
    F.log('columns read', len(S['pages']), 'entries', sum(len(x['entries']) for x in S['pages'].values()), 'cost', S['costUSD'])


if __name__ == '__main__':
    main()
