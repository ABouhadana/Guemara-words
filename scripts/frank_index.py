#!/usr/bin/env python3
"""Build the private index of Frank's Practical Talmud Dictionary from two different scans of the book.

  hires = private/frank/hires: the owner's full-quality scans (Drive "Practical Dictionary Talmud_By page"),
          one image per printed page at full resolution, made by scripts/frank_pages.py. Some pages carry
          yellow comment bubbles (listed in hires/bubbles.json).
  clean = private/frank/clean: the owner's clean copy (no bubbles, black and white, 200 dpi).

The API shrinks any image above ~1.15 megapixels, so every headword read uses strips small enough to be seen
at full resolution (one printed column wide, a few entries high).

Read A (hires, 2 x 2 tiles): every entry in full (headword, grammar, numbered senses, SEE). Its headword
       gives the letters; its vowels are not trusted on their own because these tiles are shrunk.
Read B (hires, full-resolution strips): headwords only, and whether a yellow bubble touches each one.
Read C (hires, full-resolution strips cut at other places): headwords only, vowel mark by vowel mark,
       and whether a yellow bubble touches each one.
Read D (clean copy, full resolution): headwords only, vowel mark by vowel mark.

Confirmed:
  - headword not touched by a bubble: B, C and D give the identical string (letters AND vowels);
    otherwise the judge (stronger model) sees the same place in both scans, and its reading counts if it
    equals at least two of B, C, D.
  - headword touched by a bubble: the clean copy decides what the bubble hides. Always goes to the judge,
    who sees both scans; confirmed only if the judge's reading equals D.
Anything else stays unconfirmed, for the owner.

Everything stays in the private repo; answers are cached in private/cache/frank so a re-run only pays for
what changed.

Env: ANTHROPIC_API_KEY, PRIVATE_DIR (default private), FRANK_PAGES (e.g. "1-267" or "50-53"),
     CLAUDE_MODEL (reads), JUDGE_MODEL (disagreements).
"""
import base64, difflib, hashlib, io, json, os, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

PRIVATE = os.environ.get('PRIVATE_DIR', 'private')
HIRES_DIR = os.path.join(PRIVATE, 'frank', 'hires')   # full-quality scans (some yellow bubbles)
CLEAN_DIR = os.path.join(PRIVATE, 'frank', 'clean')   # clean copy (no bubbles)
OUT = os.path.join(PRIVATE, 'frank')
CACHE = os.path.join(PRIVATE, 'cache', 'frank')
KEY = os.environ.get('ANTHROPIC_API_KEY', '').strip()
MODEL = os.environ.get('CLAUDE_MODEL', 'claude-sonnet-5-5')
JUDGE = os.environ.get('JUDGE_MODEL', 'claude-opus-5-5')
PRICE = {'claude-sonnet-5-5': (3, 15), 'claude-opus-5-5': (15, 75)}
MAX_PX, MAX_SIDE = 1_100_000, 1560   # below the API's resizing limits: the model sees every pixel
usage = {}


def log(*a):
    print(time.strftime('%H:%M:%S'), *a, flush=True)


def page_range():
    spec = os.environ.get('FRANK_PAGES', '1-267')
    out = []
    for part in spec.split(','):
        a, _, b = part.partition('-')
        out += list(range(int(a), int(b or a) + 1))
    return out


# ---------- page geometry ----------

def gutter(img, fallback=False):
    """x (fraction of width) of the white gap between the two printed columns."""
    g = img.convert('L')
    w, h = g.size
    px = g.load()
    ys = range(int(h * 0.08), int(h * 0.9), 3)
    x0, x1 = int(w * 0.38), int(w * 0.66)
    frac = [sum(1 for y in ys if px[x, y] < 128) / len(ys) for x in range(x0, x1)]
    med = [sorted(frac[max(0, i - 6):i + 7])[len(frac[max(0, i - 6):i + 7]) // 2] for i in range(len(frac))]  # drops the thin rule line
    best, i = (0, 0, 0), 0
    while i < len(med):
        if med[i] < 0.02:
            j = i
            while j < len(med) and med[j] < 0.02:
                j += 1
            if j - i > best[0]:
                best = (j - i, i, j)
            i = j
        else:
            i += 1
    if best[0] / w >= 0.01:
        return (x0 + (best[1] + best[2]) // 2) / w
    if not fallback:
        return None
    lo = min(range(len(med)), key=lambda i: (med[i], abs(i - len(med) / 2)))  # skewed page: emptiest vertical line
    return (x0 + lo) / w


def trim_dark_edges(img, x0, x1):
    """narrow [x0, x1) so it leaves out the dark edge of the book (columns that are almost all dark)."""
    g = img.convert('L')
    w, h = g.size
    px = g.load()
    ys = range(int(h * 0.1), int(h * 0.9), 7)
    dark = lambda x: sum(1 for y in ys if px[x, y] < 110) / len(ys) > 0.3   # dark or dithered book edge
    while x0 < x1 - 50 and dark(x0):
        x0 += 1
    while x1 > x0 + 50 and dark(x1 - 1):
        x1 -= 1
    return x0, x1


def columns(img):
    """the two printed columns as (x0, x1), cut in the white gap between them, with a little overlap."""
    w, h = img.size
    g = gutter(img)
    m = 0.012
    if g is None:  # skewed page or a note across both columns: cut at the emptiest line, with more overlap
        g, m = (gutter(img, True) or 0.5), 0.03
    spans = [(0, min(w, int(w * (g + m)))), (max(0, int(w * (g - m))), w)]
    return [trim_blank(img, *trim_dark_edges(img, a, b)) for a, b in spans]


def trim_blank(img, x0, x1, keep=25):
    """narrow [x0, x1) to the printed text (plus a small margin), so a strip wastes no pixels on blank paper.
    Ink columns are grouped (gaps under 150 px join); the group with most ink is the text, and groups within
    150 px of it are kept too (a comment bubble or the rule line beside the headwords)."""
    g = img.convert('L')
    w, h = g.size
    px = g.load()
    ys = range(int(h * 0.1), int(h * 0.88), 5)   # leaves out the dark band some scans have below the page
    dens = [sum(1 for y in ys if px[x, y] < 128) / len(ys) for x in range(x0, x1)]
    groups, cur = [], None
    for i, d in enumerate(dens):
        if d > 0.01:
            if cur and i - cur[1] <= 150:
                cur[1], cur[2] = i, cur[2] + d
            else:
                cur = [i, i, d]
                groups.append(cur)
    if not groups:
        return x0, x1
    main = max(groups, key=lambda g: g[2])
    a, b = main[0], main[1]
    return max(x0, x0 + a - keep), min(x1, x0 + b + 1 + keep)


def grid(img, rows, overlap=0.06):
    """2 columns x rows tiles (shrunk by the API if large: used only for the full-entry read)."""
    w, h = img.size
    out = []
    for c, (x0, x1) in enumerate(columns(img)):
        for r in range(rows):
            y0 = max(0, int(h * (r / rows - (overlap if r else 0))))
            y1 = min(h, int(h * ((r + 1) / rows + (overlap if r < rows - 1 else 0))))
            out.append(((c, r), img.crop((x0, y0, x1, y1))))
    return out


def strips(img, shift=0.0):
    """full-resolution strips: one column wide, as high as the API allows without shrinking, overlapping by
    ~200 px so every headword is whole in at least one strip. shift moves the cuts (read C vs read B)."""
    w, h = img.size
    out = []
    for c, (x0, x1) in enumerate(columns(img)):
        cw = max(x1 - x0, 1)
        sh = int(min(MAX_SIDE, MAX_PX / cw))
        y, k = (-int((sh - 200) * shift)), 0
        while True:
            y0 = max(0, y)
            y1 = min(h, y0 + sh if y >= 0 else y + sh)
            out.append(((c, k), (x0, y0, x1, y1), img.crop((x0, y0, x1, y1))))
            k += 1
            if y1 >= h:
                break
            y = y1 - 200
    return out


def png64(img, colour=False):
    b = io.BytesIO()
    (img.convert('RGB') if colour else img.convert('L')).save(b, 'PNG', optimize=True)
    return base64.b64encode(b.getvalue()).decode()


def image_part(img, colour=False):
    return {'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/png', 'data': png64(img, colour)}}


# ---------- API ----------

def ask(content, max_tokens, step, model):
    key = hashlib.sha1(json.dumps([model, max_tokens, content], sort_keys=True).encode()).hexdigest()
    f = os.path.join(CACHE, key[:2], key + '.json')
    u = usage.setdefault(step, {'model': model, 'calls': 0, 'cached': 0, 'in': 0, 'out': 0})
    if os.path.exists(f):
        u['cached'] += 1
        return json.load(open(f))['text']
    body = json.dumps({'model': model, 'max_tokens': max_tokens, 'messages': [{'role': 'user', 'content': content}]}).encode()
    for attempt in range(1, 6):
        req = urllib.request.Request('https://api.anthropic.com/v1/messages', data=body, headers={
            'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json'})
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                d = json.load(r)
            text = ''.join(c.get('text', '') for c in d['content'])
            u['calls'] += 1
            u['in'] += d.get('usage', {}).get('input_tokens', 0)
            u['out'] += d.get('usage', {}).get('output_tokens', 0)
            if d.get('stop_reason') != 'max_tokens':
                os.makedirs(os.path.dirname(f), exist_ok=True)
                json.dump({'text': text}, open(f, 'w'), ensure_ascii=False)
            return text
        except Exception as e:  # retry on network/5xx/429
            code = getattr(e, 'code', 0)
            if code in (400, 401, 403, 404) or attempt == 5:
                raise
            time.sleep(10 * attempt)


def json_array(text):
    m = re.search(r'\[.*\]', text, re.S)
    if not m:
        return []
    try:
        return json.loads(m.group(0))
    except Exception:
        return []


# ---------- prompts ----------

RULES = """This is part of a page of Frank, "The Practical Talmud Dictionary". Each entry has a Hebrew/Aramaic headword in large bold type at the right, sometimes followed by variant forms, a grammar note (e.g. prt., inf., fut., the root in parentheses), then numbered English senses in bold, each often with a Hebrew equivalent, examples, notes and a SEE line.
Copy every Hebrew headword EXACTLY as printed: every letter, every vowel point and dagesh, the * and superscript numbers, slashes and semicolons between forms. Never add, drop or normalize a vowel. If a letter or vowel is not legible or is hidden, write ? in its place (e.g. ב?ע)."""

VOWELS = """Look at every letter's vowel marks one by one before writing it. Easily confused, so check each time:
qamats (a small T under the letter) vs patach (a flat line); tsere (two dots side by side) vs segol (three dots) vs shva (two dots one above the other); hataf vowels (patach/qamats/segol with a shva beside it);
hiriq (one dot below) vs no vowel; holam (dot above) vs shuruq (dot inside vav); dagesh (dot inside the letter) present or not; shin vs sin dot.
Write exactly what is printed, even if it looks unusual."""

PROMPT_A = RULES + """
Transcribe every entry whose headword appears in this image. Reply only with a JSON array:
[{"head": "the whole bold headword line exactly (every bold form on it, with its separators ; / and its * and superscript numbers)", "grammar": "grammar note as printed or null",
  "senses": [{"n": 1, "en": "bold English gloss exactly", "he": "Hebrew equivalent exactly or null"}],
  "explanation": "first sentence of the explanatory text, or null", "see": ["SEE references exactly"],
  "cut": true if the entry continues beyond the bottom of the image}]
If the image starts in the middle of an entry, add one item {"head": null, "continues": true, "senses": [...]} for the visible part."""

PROMPT_HEADS_HIRES = RULES + """
List only the headwords (the large bold Hebrew words that begin entries) that are WHOLE in this image, top to bottom. Skip a headword cut by the top or bottom edge.
Give each headword line whole: every bold form on it, with its separators ; / and its * and superscript numbers (e.g. "בַּר אֱינִישׁ; בַּר נַשׁ*").
Some pages have yellow comment bubbles (small yellow speech-bubble shapes) stuck on them. For each headword say whether a yellow bubble touches or covers any part of it, its vowels included.
Reply only with a JSON array: [{"head": "exactly as printed", "bubble": true/false}]"""

PROMPT_B = PROMPT_HEADS_HIRES
PROMPT_C = PROMPT_HEADS_HIRES + "\n" + VOWELS
PROMPT_D = RULES + """
List only the headwords (the large bold Hebrew words that begin entries) that are WHOLE in this image, top to bottom. Skip a headword cut by the top or bottom edge.
Give each headword line whole: every bold form on it, with its separators ; / and its * and superscript numbers (e.g. "בַּר אֱינִישׁ; בַּר נַשׁ*").
""" + VOWELS + """
Reply only with a JSON array of strings."""

JUDGE_PROMPT = RULES + """
Readings of a headword disagree, or a yellow comment bubble touches it. You see the same place in two different scans of the book: first the sharp scan (it may carry yellow comment bubbles), then the clean copy (no bubbles, less sharp).
""" + VOWELS + """
Where a yellow bubble hides part of the headword in the sharp scan, take that part from the clean copy. Write the headword exactly as printed.
Reply only with a JSON array: [{"i": 0, "head": "exactly as printed"}]
Item (readings B and C are from the sharp scan, D from the clean copy): """


def strip_marks(s):
    return re.sub(r'[֑-ׇ*¹²³\d?]', '', s or '').strip()


def suspicious(h):
    if '?' in h:
        return 'unreadable or hidden mark'
    if not re.match(r'^[א-ת(]', h):
        return 'does not start with a letter (cut off?)'
    return None


# ---------- reading ----------

def heads(items):
    """[(head, bubble)] from a list of strings or {"head", "bubble"} objects"""
    out = []
    for x in items:
        if isinstance(x, str):
            out.append((x.strip(), False))
        elif isinstance(x, dict) and isinstance(x.get('head'), str):
            out.append((x['head'].strip(), bool(x.get('bubble'))))
    return out


def read_page(p):
    hires = Image.open(os.path.join(HIRES_DIR, f'p{p:03d}.png')).convert('RGB')
    clean = Image.open(os.path.join(CLEAN_DIR, f'p{p:03d}.png')).convert('L')
    a_tiles, reads = [], {'B': [], 'C': [], 'D': []}
    for (c, r), t in grid(hires, 2):
        a_tiles.append((c, [e for e in json_array(ask([image_part(t), {'type': 'text', 'text': PROMPT_A}], 6000, 'frank-read-A', MODEL))
                            if isinstance(e, dict) and isinstance(e.get('head'), str) and e['head'].strip()]))
    for name, img, prompt, shift, colour in (('B', hires, PROMPT_B, 0.0, True),
                                             ('C', hires, PROMPT_C, 0.5, True),
                                             ('D', clean, PROMPT_D, 0.0, False)):
        for (c, k), box, t in strips(img, shift):
            items = [{'head': h, 'bubble': bub, 'box': box}
                     for h, bub in heads(json_array(ask([image_part(t, colour), {'type': 'text', 'text': prompt}], 1500, f'frank-read-{name}', MODEL))) if h]
            reads[name].append((c, items))
    return p, a_tiles, reads


def sequence(tiles, key):
    """One list per page, in reading order (column by column, top to bottom), from overlapping tiles/strips.
    A headword whole in two overlapping pieces is at the end of one and the start of the next: the longest run
    of headwords (same letters, same order, up to 4) that ends the previous piece and starts the next one is
    kept once, with both readings. Returns [{'items': [...]}] slots."""
    seq, prev_col, prev = [], None, []
    for col, items in tiles:
        k = 0
        if col == prev_col:
            pb = [strip_marks(key(s_['items'][0])) for s_ in prev]
            nb = [strip_marks(key(it)) for it in items]
            for n in range(min(4, len(pb), len(nb)), 0, -1):
                if pb[-n:] == nb[:n]:
                    k = n
                    break
            for s_, it in zip(prev[-k:] if k else [], items[:k]):
                s_['items'].append(it)
        new = [{'items': [it]} for it in items[k:]]
        seq += new
        prev = (prev[-k:] if k else []) + new if col == prev_col else new
        prev_col = col
    return seq


def align(a_bare, x_bare):
    """map positions of x onto a (same letters in the same order; a run of the same length with different
    letters is mapped one to one and marked uncertain)."""
    out = {}
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a_bare, x_bare, autojunk=False).get_opcodes():
        if op == 'equal':
            out.update({i1 + d: (j1 + d, False) for d in range(i2 - i1)})
        elif op == 'replace':
            if i2 - i1 == j2 - j1:
                out.update({i1 + d: (j1 + d, True) for d in range(i2 - i1)})
            else:  # pair by similarity, keeping the order
                j = j1
                for i in range(i1, i2):
                    for jj in range(j, j2):
                        if difflib.SequenceMatcher(None, a_bare[i], x_bare[jj]).ratio() >= 0.6:
                            out[i], j = (jj, True), jj + 1
                            break
    return out


def merge(p, a_tiles, reads):
    """One entry per headword of read A (in page order); attach the readings of the same headword from B, C, D,
    found by aligning the four lists of headwords in page order (so two entries with the same letters but
    different vowels, like בַּר and בָּר, stay two entries)."""
    a_seq = sequence(a_tiles, lambda e: e['head'])
    for s_ in a_seq:  # the fullest transcription of an entry seen in two tiles
        s_['entry'] = max(s_['items'], key=lambda e: len(json.dumps(e.get('senses') or [], ensure_ascii=False)) + (0 if e.get('cut') else 50))
    a_bare = [strip_marks(s_['entry']['head']) for s_ in a_seq]
    seqs = {n: sequence(reads[n], lambda x: x['head']) for n in reads}
    maps = {n: align(a_bare, [strip_marks(s_['items'][0]['head']) for s_ in seqs[n]]) for n in seqs}
    used = {n: set() for n in seqs}
    out = []
    for i, s_ in enumerate(a_seq):
        e = s_['entry']
        r, unsure, bubble, boxes = {}, False, False, {}
        for n in ('B', 'C', 'D'):
            m = maps[n].get(i)
            if m is None:
                r[n], boxes[n] = [], None
                continue
            j, fz = m
            used[n].add(j)
            slot = seqs[n][j]['items']
            r[n] = sorted({x['head'] for x in slot})
            boxes[n] = slot[0]['box']
            unsure |= fz
            bubble |= any(x['bubble'] for x in slot)
        b = r['B'][0] if len(r['B']) == 1 else None
        # a headword touched by a bubble, or matched only uncertainly, is never confirmed without the judge
        agree = (not bubble) and (not unsure) and b is not None and r['C'] == [b] and r['D'] == [b] and suspicious(b) is None
        out.append({'page': p, 'order': i, 'head': b if agree else e['head'].strip(), 'bare': a_bare[i],
                    'grammar': e.get('grammar'), 'senses': e.get('senses') or [], 'explanation': e.get('explanation'),
                    'see': e.get('see') or [], 'agree': agree, 'settledBy': 'B=C=D' if agree else None,
                    'bubble': bubble, 'readA': e['head'].strip(), 'readB': r['B'], 'readC': r['C'], 'readD': r['D'], '_boxes': boxes})
    missing = sorted({seqs[n][j]['items'][0]['head'] for n in seqs for j in range(len(seqs[n])) if j not in used[n]})
    return out, missing


def judge(p, disputed):
    """one call per headword: the sharp strip where B or C found it, and the clean strip where D found it."""
    hires = Image.open(os.path.join(HIRES_DIR, f'p{p:03d}.png')).convert('RGB')
    clean = Image.open(os.path.join(CLEAN_DIR, f'p{p:03d}.png')).convert('L')
    fixed = {}
    for i, d in enumerate(disputed):
        bx = d['_boxes']['B'] or d['_boxes']['C']
        dx = d['_boxes']['D']
        imgs = []
        if bx:
            imgs.append(image_part(hires.crop(tuple(bx)), True))
        if dx:
            imgs.append(image_part(clean.crop(tuple(dx))))
        if not imgs:
            continue
        item = [{'i': 0, 'letters': d['bare'], 'reading_A': d['readA'], 'reading_B': d['readB'], 'reading_C': d['readC'],
                 'reading_D': d['readD'], 'bubble_on_sharp_scan': d['bubble']}]
        for r in json_array(ask(imgs + [{'type': 'text', 'text': JUDGE_PROMPT + json.dumps(item, ensure_ascii=False)}], 800, 'frank-judge', JUDGE)):
            if isinstance(r, dict) and r.get('head'):
                fixed[i] = r['head'].strip()
    return fixed


def main():
    if not KEY:
        sys.exit('ANTHROPIC_API_KEY missing')
    pages = [p for p in page_range() if os.path.exists(os.path.join(HIRES_DIR, f'p{p:03d}.png'))
             and os.path.exists(os.path.join(CLEAN_DIR, f'p{p:03d}.png'))]
    log('pages', len(pages))
    index, report = [], {}
    with ThreadPoolExecutor(3) as ex:
        results = list(ex.map(read_page, pages))
    for p, a, reads in results:
        entries, missing = merge(p, a, reads)
        disputed = [e for e in entries if not e['agree']]
        if disputed:
            fixed = judge(p, disputed)
            for i, e in enumerate(disputed):
                pick = fixed.get(i)
                e['judge'] = pick
                if not pick or suspicious(pick):
                    continue
                if e['bubble']:
                    ok, how = e['readD'] == [pick], 'bubble: clean copy + judge'   # the clean copy decides what a bubble hides
                else:
                    ok, how = (pick in e['readB']) + (pick in e['readC']) + (pick in e['readD']) >= 2, 'judge + 2 reads'
                if ok:
                    e['head'], e['bare'], e['agree'], e['settledBy'] = pick, strip_marks(pick), True, how
        for e in entries:
            e.pop('_boxes', None)
            if suspicious(e['head']):
                e['flag'] = suspicious(e['head'])
        index += entries
        report[p] = {'entries': len(entries), 'agree': sum(e['agree'] for e in entries),
                     'bubble': sum(e['bubble'] for e in entries), 'notInReadA': missing}
        log(f'p{p}', report[p]['entries'], 'entries', report[p]['entries'] - report[p]['agree'], 'unconfirmed,',
            report[p]['bubble'], 'touched by a bubble')
    os.makedirs(OUT, exist_ok=True)
    old = json.load(open(os.path.join(OUT, 'index.json'))) if os.path.exists(os.path.join(OUT, 'index.json')) else {'entries': []}
    keep = [e for e in old['entries'] if e['page'] not in set(pages)]
    allE = sorted(keep + index, key=lambda e: (e['page'], e.get('order', 0), e['head']))
    cost = {k: round(v['in'] / 1e6 * PRICE.get(v['model'], (3, 15))[0] + v['out'] / 1e6 * PRICE.get(v['model'], (3, 15))[1], 2) for k, v in usage.items()}
    json.dump({'source': 'Frank, The Practical Talmud Dictionary (private working index; full-quality scans + clean copy)', 'entries': allE},
              open(os.path.join(OUT, 'index.json'), 'w'), ensure_ascii=False, indent=0)
    json.dump({'pages': report, 'usage': usage, 'cost': cost,
               'totals': {'entries': len(allE), 'confirmed': sum(e['agree'] for e in allE)}},
              open(os.path.join(OUT, 'index-report.json'), 'w'), ensure_ascii=False, indent=1)
    log('done', len(allE), 'entries;', sum(e['agree'] for e in allE), 'confirmed; cost', cost)


if __name__ == '__main__':
    main()
