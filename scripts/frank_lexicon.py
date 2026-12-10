#!/usr/bin/env python3
"""Frank's dictionary for the Lexique 500: which entry (if any) is the SAME word, letters AND vowels.

Uses the index built by scripts/frank_index.py (private/frank/index.json). For every Lexique word:
  1. a confirmed headword with exactly the Lexique's letters and vowels → "match";
  2. otherwise every entry with the same letters (any vowels, confirmed or not) is read again, blind to the
     Lexique: the headword line alone, enlarged 2x, by two models on the sharp scan and once on the clean copy,
     vowel by vowel. Confirmed only if the three reads are identical (under a bubble: the clean copy decides
     and both sharp reads must agree with it where they can see). Then:
       same vowels as the Lexique → "match"; other vowels → "differs" (a different entry: never a source,
       only shown to the owner); reads disagree → "unclear" (not used);
  3. a matched entry whose senses were not read (no full entry read) gets its entry read in full (strong model).
Nothing is ever copied into the public app: the output stays in private/results/lexicon-frank.json.

Env: ANTHROPIC_API_KEY, PRIVATE_DIR (default private), CLAUDE_MODEL, JUDGE_MODEL.
"""
import json, os, re, sys, unicodedata, itertools
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
import frank_index as fi  # noqa: E402

PRIVATE = fi.PRIVATE
OUT = os.path.join(PRIVATE, 'results', 'lexicon-frank.json')
LEX = json.load(open(os.path.join(os.path.dirname(__file__), '..', 'src', 'data', 'lexique-500.json')))['words']


def vf(s):
    """letters, vowel points, dagesh, shin/sin dots (no cantillation, stress mark, *, numbers)."""
    s = unicodedata.normalize('NFC', s or '')
    s = re.sub(r'[^ְ-ׇֽֿׁׂא-ת ]', '', s)
    return re.sub(r'\s+', ' ', s).strip()


def cons(s):
    return re.sub(r'[^א-ת ]', '', vf(s)).replace('ך', 'כ').replace('ם', 'מ').replace('ן', 'נ').replace('ף', 'פ').replace('ץ', 'צ')


def forms(head):
    """every form a headword line stands for: 'אִיתְּמַר/אִתְּמַר', '(ל)קַמֵּי', 'סָפֵק; סְפֵיקָא*', 'קָם בְּ-'."""
    out = set()
    h = re.sub(r'[*¹²³⁴֥֫]|\(\d\)', '', head or '')
    for part in re.split(r'[;,]', h):
        toks = part.split()
        if not toks:
            continue
        opts = []
        for t in toks:
            ex = []
            for a in t.split('/'):
                m = re.match(r'^\(([^)]*)\)(.*)$', a)
                ex += [m.group(2), m.group(1) + m.group(2)] if m else [a]
            opts.append(ex)
        for combo in itertools.product(*opts):
            s = ' '.join(combo).replace('...', ' ').replace('…', ' ')
            s = re.sub(r'[-־]+(\s|$)', r'\1', s).strip()
            if vf(s):
                out.add(vf(s))
    return out


PROMPT_HEAD = fi.RULES + '\n' + fi.VOWELS + """
This image shows one bold headword line of the dictionary, enlarged. Copy that bold line exactly (only bold forms).
Reply only with JSON: {"head": "..."}"""

PROMPT_ENTRY = fi.RULES + """
This image shows one column of the page from the entry whose headword line is at the top. Transcribe THAT entry only
(stop at the next bold headword line). Reply only with JSON:
{"head": "the bold headword line", "grammar": "grammar note or null", "senses": [{"n": 1, "en": "bold English gloss exactly", "he": "Hebrew equivalent or null"}], "see": ["..."]}"""


def enlarge(img):
    return img.resize((img.width * 2, img.height * 2), Image.LANCZOS)


pages = {}


def page(p):
    if p not in pages:
        hires = Image.open(os.path.join(fi.HIRES_DIR, f'p{p:03d}.png')).convert('RGB')
        clean = Image.open(os.path.join(fi.CLEAN_DIR, f'p{p:03d}.png')).convert('L')
        hc, cc = fi.columns(hires), fi.columns(clean)
        (ht, hb), (ct, cb) = fi.text_rows(hires, hc[0][0], hc[1][1]), fi.text_rows(clean, cc[0][0], cc[1][1])
        pages[p] = (hires, clean, hc, cc, lambda y: ct + (y - ht) * (cb - ct) / max(1, hb - ht))
    return pages[p]


def reread(e):
    """headword line read again, enlarged, blind: two models on the sharp scan, one on the clean copy."""
    hires, clean, hc, cc, tomap = page(e['page'])
    x0, x1 = hc[e['col']]
    sharp = enlarge(fi.window(hires, x0 + (x1 - x0) // 3, x1, e['y'] - 10, e['y'] + 75))
    cx0, cx1 = cc[e['col']]
    cy = tomap(e['y'])
    soft = enlarge(fi.window(clean, cx0 + (cx1 - cx0) // 3, cx1, cy - 35, cy + 60))
    r = {}
    for name, img, colour, model in (('S1', sharp, True, fi.MODEL), ('S2', sharp, True, fi.JUDGE), ('K', soft, False, fi.JUDGE)):
        r[name] = (fi.json_object(fi.ask([fi.image_part(img, colour), {'type': 'text', 'text': PROMPT_HEAD}], 300, f'lexfrank-{name}', model)).get('head') or '').strip()
    a, b, k = vf(r['S1']), vf(r['S2']), vf(r['K'])
    ok = bool(k) and (a == b == k if not e.get('bubble') else (k == b and (a == k or not a)))
    return (r['K'] if ok else None), r


def read_entry(e):
    hires, clean, hc, cc, tomap = page(e['page'])
    x0, x1 = hc[e['col']]
    E = [z for z in INDEX if z['page'] == e['page'] and z['col'] == e['col'] and z['y'] > e['y'] + 40]
    y1 = min([z['y'] for z in E], default=hires.size[1]) + 20
    img = fi.window(hires, x0, x1, e['y'] - 20, min(y1, e['y'] + 1500))
    if img.width * img.height > fi.MAX_PX:
        f = (fi.MAX_PX / (img.width * img.height)) ** 0.5
        img = img.resize((int(img.width * f), int(img.height * f)), Image.LANCZOS)
    return fi.json_object(fi.ask([fi.image_part(img, True), {'type': 'text', 'text': PROMPT_ENTRY}], 2500, 'lexfrank-entry', fi.JUDGE))


INDEX = json.load(open(os.path.join(PRIVATE, 'frank', 'index.json')))['entries']


def main():
    if not fi.KEY:
        sys.exit('ANTHROPIC_API_KEY missing')
    by_form, by_cons = {}, {}
    for e in INDEX:
        h = e['head'] if e.get('agree') else (e.get('judge') or e.get('readE') or e.get('readC') or e.get('readA') or '')
        for f in forms(h):
            if e.get('agree'):
                by_form.setdefault(f, []).append(e)
            by_cons.setdefault(cons(f), []).append(e)
    out, todo_read, todo_entry = {}, {}, {}
    for w in LEX:
        t = vf(w['he'].replace('?', '').replace('!', ''))
        exact = by_form.get(t, [])
        cands = [] if exact else [e for e in by_cons.get(cons(t), []) if not e.get('agree') or t not in forms(e['head'])]
        out[w['n']] = {'he': w['he'], 'form': t, 'exact': exact, 'cands': cands}
        for e in cands:
            todo_read[(e['page'], e['order'])] = e
    fi.log(f"{sum(1 for v in out.values() if v['exact'])} words with a confirmed exact entry; {len(todo_read)} entries to read again")
    with ThreadPoolExecutor(4) as ex:
        reads = dict(zip(todo_read, ex.map(reread, todo_read.values())))
    result = {}
    for n, v in out.items():
        t = v['form']
        match = list(v['exact'])
        differs, unclear = [], []
        for e in v['cands']:
            head, r = reads[(e['page'], e['order'])]
            if head is None:
                unclear.append({'page': e['page'], 'reads': r})
            elif t in forms(head):
                match.append({**e, 'head': head, 'settledBy': 'lexicon re-read (3 identical reads)'})
            elif cons(t) in {cons(f) for f in forms(head)}:
                differs.append({'page': e['page'], 'head': head})
        for e in match:
            if not e.get('senses') and not e.get('see'):
                todo_entry[(e['page'], e['order'])] = e
        result[n] = {'he': v['he'], 'status': 'match' if match else 'differs' if differs else 'unclear' if unclear else 'none',
                     'entries': match, 'differs': differs, 'unclear': unclear}
    fi.log(f'{len(todo_entry)} matched entries without senses: reading them in full')
    with ThreadPoolExecutor(4) as ex:
        full = dict(zip(todo_entry, ex.map(read_entry, todo_entry.values())))
    for v in result.values():
        for e in v['entries']:
            f = full.get((e['page'], e['order']))
            if f and f.get('senses'):
                e['senses'], e['grammar'], e['see'], e['sensesFrom'] = f['senses'], f.get('grammar'), f.get('see') or [], 'entry re-read'
            for k in ('readFind', 'readA', 'readC', 'readD', 'readE', 'judge', 'bare'):
                e.pop(k, None)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    c = {}
    for v in result.values():
        c[v['status']] = c.get(v['status'], 0) + 1
    cost = {s: round(u['in'] / 1e6 * fi.PRICE[u['model']][0] + u['out'] / 1e6 * fi.PRICE[u['model']][1], 2) for s, u in fi.usage.items()}
    json.dump({'counts': c, 'usage': fi.usage, 'cost': cost, 'costTotal': round(sum(cost.values()), 2), 'words': result},
              open(OUT, 'w'), ensure_ascii=False, indent=1)
    fi.log('Lexique words in Frank:', c, f'cost ${sum(cost.values()):.2f}')


if __name__ == '__main__':
    main()
