#!/usr/bin/env python3
"""Build the private index of Frank's Practical Talmud Dictionary from two different scans of the book.

  hires = private/frank/hires: the owner's full-quality scans (Drive "Practical Dictionary Talmud_By page"),
          one image per printed page at full resolution, made by scripts/frank_pages.py. Some pages carry
          yellow comment bubbles.
  clean = private/frank/clean: the owner's clean copy (no bubbles, black and white, 200 dpi).

Each headword is identified by its PLACE on the page (column and height), never by its letters alone, so two
entries with the same letters (בַּר / בָּר) stay two entries.

1. Find (code, no AI): the places where a headword line may start, from the thickness of the strokes near the
   right edge of each column (bold Hebrew). Exact positions; generous on purpose.
2. Read A (hires, 2 x 2 tiles): every entry in full (headword line, grammar, senses, SEE), attached to the
   headword found at the same place.
3. For each place, small images starting at that line, at full resolution: C (sharp scan, CLAUDE_MODEL) says
   whether a headword line starts there and copies it; if so, D (clean copy, same place, CLAUDE_MODEL) and
   E (sharp scan, JUDGE_MODEL) do the same, vowel by vowel. A place is a headword only if C and E say so.
Confirmed:
  - no bubble: C, D and E identical (letters AND vowels); otherwise the judge (JUDGE_MODEL) sees both images
    and its reading counts if it equals at least two of C, D, E;
  - a bubble touches the headword: the clean copy decides what the bubble hides: always the judge, and
    confirmed only if the judge's reading equals D.
Anything else stays unconfirmed, for the owner.

Everything stays in the private repo; answers are cached in private/cache/frank so a re-run only pays for
what changed.

Env: ANTHROPIC_API_KEY, PRIVATE_DIR (default private), FRANK_PAGES (e.g. "1-267" or "50-53"),
     CLAUDE_MODEL (reads), JUDGE_MODEL (read E and the judge).
"""
import base64, difflib, hashlib, io, json, os, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
import numpy as np
from scipy import ndimage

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
FIND_SCALE = 0.6                     # finding headwords needs no full sharpness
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


def strips(img, scale=1.0, shift=0.0):
    """strips one column wide, as high as the API allows without shrinking them further (after scaling by
    `scale`), overlapping by ~260 px of the page. Returns ((col, k), (x0, y0, x1, y1) on the page, image)."""
    w, h = img.size
    out = []
    for c, (x0, x1) in enumerate(columns(img)):
        cw = max(x1 - x0, 1) * scale
        sh = int(min(MAX_SIDE, MAX_PX / cw) / scale)      # strip height on the page
        y, k = -int((sh - 260) * shift), 0
        while True:
            y0 = max(0, y)
            y1 = min(h, y + sh)
            t = img.crop((x0, y0, x1, y1))
            if scale != 1:
                t = t.resize((max(1, int(t.width * scale)), max(1, int(t.height * scale))), Image.LANCZOS)
            out.append(((c, k), (x0, y0, x1, y1), t))
            k += 1
            if y1 >= h:
                break
            y = y1 - 260
    return out


def text_rows(img, x0, x1):
    """first and last rows with print in this column (to map a height from one scan to the other)."""
    g = img.convert('L')
    w, h = g.size
    px = g.load()
    xs = range(x0, x1, 4)
    rows = [y for y in range(int(h * 0.02), int(h * 0.97), 2) if 0.01 < sum(1 for x in xs if px[x, y] < 128) / len(xs) < 0.5]   # print, not the dark band below some scans
    return (rows[0], rows[-1]) if rows else (0, h)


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

RULES = """This is part of a page of Frank, "The Practical Talmud Dictionary". Each entry begins with a Hebrew/Aramaic headword line in large bold type at the right, sometimes with several bold forms, then a grammar note (e.g. prt., inf., the root in parentheses), numbered English senses in bold, each often with a Hebrew equivalent, examples, notes and a SEE line.
Copy Hebrew headwords EXACTLY as printed: every letter, every vowel point and dagesh, the * and superscript numbers, slashes and semicolons between bold forms. Only bold forms: leave out non-bold notes such as (pl. ...) or the root in parentheses. Never add, drop or normalize a vowel. If a letter or vowel is not legible or is hidden, write ? in its place (e.g. ב?ע)."""

VOWELS = """Look at every letter's vowel marks one by one before writing it. Easily confused, so check each time:
qamats (a small T under the letter) vs patach (a flat line); tsere (two dots side by side) vs segol (three dots) vs shva (two dots one above the other); hataf vowels (patach/qamats/segol with a shva beside it);
hiriq (one dot below) vs no vowel; holam (dot above) vs shuruq (dot inside vav); dagesh (dot inside the letter) present or not; mappiq in a final he; shin vs sin dot.
Write exactly what is printed, even if it looks unusual."""

PROMPT_FIND = RULES + """
List every headword line (large bold Hebrew beginning an entry) visible in this image, top to bottom, including one only partly visible at the top or bottom edge.
For each give: "head" (the bold headword line as printed, see the rules), "y" (the height of its middle in the image, from 0 = top edge to 1 = bottom edge, two decimals),
"whole" (false if cut by the top or bottom edge), "bubble" (true if a yellow comment bubble, a small yellow speech-bubble shape, touches or covers any part of it, its vowels included).
Reply only with a JSON array: [{"head": "...", "y": 0.42, "whole": true, "bubble": false}]"""

PROMPT_A = RULES + """
Transcribe every entry whose headword line appears in this image. Reply only with a JSON array:
[{"head": "the bold headword line exactly", "y": height of the headword line's middle in the image from 0 = top to 1 = bottom,
  "grammar": "grammar note as printed or null",
  "senses": [{"n": 1, "en": "bold English gloss exactly", "he": "Hebrew equivalent exactly or null"}],
  "explanation": "first sentence of the explanatory text, or null", "see": ["SEE references exactly"],
  "cut": true if the entry continues beyond the bottom of the image}]
Skip the part of an entry whose headword line is above this image."""

PROMPT_ONE = RULES + """
This image is a narrow band of one column of the dictionary. Is there a headword line in it: large bold Hebrew at the right edge of the column, beginning an entry (often followed by an English gloss in bold on the left)?
Ignore any line cut by the top or bottom edge of the image; look at the whole lines. Ordinary text lines, Hebrew examples in normal type, and bold English alone do not count.
If there is a headword line, copy it exactly (if there are two, the upper one).
""" + VOWELS + """
Also say whether a yellow comment bubble (small yellow speech-bubble shape) touches or covers any part of it.
Reply only with JSON: {"headword": true/false, "head": "exactly as printed, or null", "bubble": true/false}"""

JUDGE_PROMPT = RULES + """
Readings of this headword line disagree, or a yellow comment bubble touches it. You see the same place in two different scans of the book: first the sharp scan (it may carry yellow comment bubbles), then the clean copy (no bubbles, less sharp). The headword line is the bold Hebrew line at the right edge, near the top of each image.
""" + VOWELS + """
Where a yellow bubble hides part of the headword in the sharp scan, take that part from the clean copy. Write the headword line exactly as printed.
Readings so far (C and E from the sharp scan, D from the clean copy): {readings}
Reply only with JSON: {{"head": "exactly as printed"}}"""


def strip_marks(s):
    return re.sub(r'[֑-ׇ*¹²³\d?]', '', s or '').strip()


def suspicious(h):
    if '?' in h:
        return 'unreadable or hidden mark'
    if not re.match(r'^[א-ת(]', h):
        return 'does not start with a letter (cut off?)'
    return None


# ---------- reading ----------

def json_object(text):
    text = text.replace('{{', '{').replace('}}', '}')
    m = re.search(r'\{.*\}', text, re.S)
    if not m:
        return {}
    try:
        d = json.loads(m.group(0))
        return d if isinstance(d, dict) else {}
    except Exception:
        return {}


def candidates(hires, scale=0.5):
    """Places on the page where a headword line may start, found by code (exact positions, no AI):
    (1) bold strokes that survive thinning, near the right edge of a column (Hebrew starts at the right);
    (2) text lines whose strokes are thicker than ordinary text, near the right edge.
    Generous on purpose: the reads then say whether each place really holds a headword line.
    Returns [{'col', 'y'}] with y the top of the line on the page."""
    H = hires.size[1]
    out = []
    for c, (x0, x1) in enumerate(columns(hires)):
        a = np.array(hires.crop((x0, 0, x1, H)).convert('L').resize((max(1, int((x1 - x0) * scale)), int(H * scale)), Image.LANCZOS))
        ink = a < 140
        ink[:, ink.mean(0) > 0.3] = False            # vertical rules, dark book edges
        W = a.shape[1]
        ys = []
        er = ndimage.binary_erosion(ink, structure=np.ones((3, 3)), iterations=2)
        rows = np.where(er[:, int(W * 0.72):].any(1))[0]
        for y in rows:
            if not ys or y - ys[-1][1] > 12:
                ys.append([y, y])
            else:
                ys[-1][1] = y
        found = [g[0] for g in ys if er[g[0]:g[1] + 1, int(W * 0.72):].sum() >= 3]
        edges = [np.where(r)[0].max() for r in ink if r.any()]
        R = int(np.percentile(edges, 90)) if edges else W - 1
        zone = ink[:, max(0, R - int(W * 0.28)):R + 3]
        on = zone.mean(1) > 0.01
        dt = ndimage.distance_transform_edt(zone)
        y = 0
        while y < len(on):
            if on[y]:
                z = y
                while z < len(on) and on[z]:
                    z += 1
                band = dt[y:z]
                vals = band[band > 0]
                if z - y >= 6 and len(vals) and np.percentile(vals, 95) >= 2.2:
                    found.append(y)
                y = z
            else:
                y += 1
        for fy in sorted(found):
            py = int(fy / scale)
            if py < 230 or py > H - 380:                  # running head; page number and the band below the page
                continue
            if out and out[-1]['col'] == c and py - out[-1]['y'] < 40:
                continue
            out.append({'col': c, 'y': py})
    return out


def window(img, x0, x1, y0, y1):
    h = img.size[1]
    return img.crop((x0, max(0, int(y0)), x1, min(h, int(y1))))


def read_page(p):
    hires = Image.open(os.path.join(HIRES_DIR, f'p{p:03d}.png')).convert('RGB')
    clean = Image.open(os.path.join(CLEAN_DIR, f'p{p:03d}.png')).convert('L')
    # full entries (senses), attached later to the headword at the same place
    a_found = []
    for (c, r), t in grid(hires, 2):
        h = hires.size[1]
        y0 = max(0, int(h * (r / 2 - (0.06 if r else 0))))
        y1 = min(h, int(h * ((r + 1) / 2 + (0.06 if r < 1 else 0))))
        for e in json_array(ask([image_part(t), {'type': 'text', 'text': PROMPT_A}], 6000, 'frank-read-A', MODEL)):
            if isinstance(e, dict) and isinstance(e.get('head'), str) and e['head'].strip():
                try:
                    e['_y'] = y0 + max(0.0, min(1.0, float(e.get('y')))) * (y1 - y0)
                except Exception:
                    e['_y'] = None
                e['_col'] = c
                a_found.append(e)
    # a height on the sharp scan, on the clean copy (top of the running head to the page number, whole width)
    hc, cc = columns(hires), columns(clean)
    (ht, hb), (ct, cb) = text_rows(hires, hc[0][0], hc[1][1]), text_rows(clean, cc[0][0], cc[1][1])
    tomap = lambda y: ct + (y - ht) * (cb - ct) / max(1, hb - ht)
    out = []
    for cand in candidates(hires):
        (hx0, hx1), (cx0, cx1) = hc[cand['col']], cc[cand['col']]
        sharp = window(hires, hx0, hx1, cand['y'] - 15, cand['y'] + 110)
        cy = tomap(cand['y'])
        soft = window(clean, cx0, cx1, cy - 45, cy + 95)    # wider: the two scans line up only roughly
        reads = {}
        for name, img, colour, model in (('C', sharp, True, MODEL), ('E', sharp, True, JUDGE)):
            r = json_object(ask([image_part(img, colour), {'type': 'text', 'text': PROMPT_ONE}], 600, f'frank-read-{name}', model))
            reads[name] = {'is': r.get('headword') is True, 'head': (r.get('head') or '').strip(), 'bubble': bool(r.get('bubble'))}
        if not (reads['C']['is'] or reads['E']['is']):
            continue                                           # neither read sees a headword line here
        r = json_object(ask([image_part(soft), {'type': 'text', 'text': PROMPT_ONE}], 600, 'frank-read-D', MODEL))
        reads['D'] = {'is': r.get('headword') is True, 'head': (r.get('head') or '').strip(), 'bubble': False}
        letters = strip_marks(reads['E']['head'] or reads['C']['head'])
        cand_a = [e for e in a_found if e['_col'] == cand['col'] and e['_y'] is not None and abs(e['_y'] - cand['y']) < 300]
        cand_a.sort(key=lambda e: (-difflib.SequenceMatcher(None, strip_marks(e['head']), letters).ratio(), abs(e['_y'] - cand['y'])))
        entry = cand_a[0] if cand_a and difflib.SequenceMatcher(None, strip_marks(cand_a[0]['head']), letters).ratio() >= 0.6 else None
        out.append({'g': {'col': cand['col'], 'y': cand['y'], 'heads': [reads['C']['head']], 'bubble': False},
                    'letters': letters, 'reads': reads, 'entry': entry, 'sharp': sharp, 'soft': soft})
    # the same headword found at two nearby places: keep one
    kept = []
    for it in out:
        prev = kept[-1] if kept else None
        if prev and prev['g']['col'] == it['g']['col'] and it['g']['y'] - prev['g']['y'] < 120 and prev['letters'] == it['letters']:
            continue
        kept.append(it)
    return p, kept


def judge(item):
    r = item['reads']
    readings = json.dumps({k: r[k]['head'] for k in r}, ensure_ascii=False)
    content = [image_part(item['sharp'], True), image_part(item['soft']),
               {'type': 'text', 'text': JUDGE_PROMPT.format(letters=item['letters'], readings=readings)}]
    return (json_object(ask(content, 400, 'frank-judge', JUDGE)).get('head') or '').strip()


def decide(p, items):
    out = []
    for i, it in enumerate(items):
        g, r, e = it['g'], it['reads'], it['entry']
        c, d, ee = r['C']['head'], r['D']['head'], r['E']['head']
        bubble = g['bubble'] or r['C']['bubble'] or r['E']['bubble']
        rec = {'page': p, 'order': i, 'col': g['col'], 'y': round(g['y']), 'bare': it['letters'], 'bubble': bubble,
               'readFind': sorted(set(g['heads'])), 'readA': e['head'].strip() if e else None,
               'readC': c, 'readD': d, 'readE': ee, 'judge': None,
               'grammar': e.get('grammar') if e else None, 'senses': (e.get('senses') or []) if e else [],
               'explanation': e.get('explanation') if e else None, 'see': (e.get('see') or []) if e else [],
               'agree': False, 'settledBy': None}
        if not e:
            rec['flag'] = 'no full entry read for this headword (senses missing)'
        if not bubble and c and c == d == ee and suspicious(c) is None:
            rec.update(head=c, agree=True, settledBy='C=D=E')
        else:
            pick = judge(it)
            rec['judge'] = pick
            if pick and suspicious(pick) is None:
                if bubble:
                    ok, how = pick == d, 'bubble: clean copy + judge'   # the clean copy decides what a bubble hides
                else:
                    ok, how = (pick == c) + (pick == d) + (pick == ee) >= 2, 'judge + 2 reads'
                if ok:
                    rec.update(head=pick, agree=True, settledBy=how)
            if not rec['agree']:
                rec['head'] = pick or ee or c or d or (rec['readA'] or '')
        if suspicious(rec['head']):
            rec['flag'] = suspicious(rec['head'])
        out.append(rec)
    return out


def main():
    if not KEY:
        sys.exit('ANTHROPIC_API_KEY missing')
    pages = [p for p in page_range() if os.path.exists(os.path.join(HIRES_DIR, f'p{p:03d}.png'))
             and os.path.exists(os.path.join(CLEAN_DIR, f'p{p:03d}.png'))]
    log('pages', len(pages))
    index, report = [], {}
    with ThreadPoolExecutor(int(os.environ.get("FRANK_WORKERS", "6"))) as ex:   # pages read at the same time
        results = list(ex.map(read_page, pages))
    for p, items in results:
        entries = decide(p, items)
        index += entries
        report[p] = {'entries': len(entries), 'agree': sum(e['agree'] for e in entries),
                     'bubble': sum(e['bubble'] for e in entries), 'noSenses': sum(1 for e in entries if not e['senses'])}
        log(f'p{p}', report[p]['entries'], 'entries', report[p]['entries'] - report[p]['agree'], 'unconfirmed,',
            report[p]['bubble'], 'touched by a bubble')
    os.makedirs(OUT, exist_ok=True)
    old = json.load(open(os.path.join(OUT, 'index.json'))) if os.path.exists(os.path.join(OUT, 'index.json')) else {'entries': []}
    keep = [e for e in old['entries'] if e['page'] not in set(pages)]
    allE = sorted(keep + index, key=lambda e: (e['page'], e.get('order', 0)))
    cost = {k: round(v['in'] / 1e6 * PRICE.get(v['model'], (3, 15))[0] + v['out'] / 1e6 * PRICE.get(v['model'], (3, 15))[1], 2) for k, v in usage.items()}
    json.dump({'source': 'Frank, The Practical Talmud Dictionary (private working index; full-quality scans + clean copy)', 'entries': allE},
              open(os.path.join(OUT, 'index.json'), 'w'), ensure_ascii=False, indent=0)
    json.dump({'pages': report, 'usage': usage, 'cost': cost, 'costTotal': round(sum(cost.values()), 2),
               'totals': {'entries': len(allE), 'confirmed': sum(e['agree'] for e in allE)}},
              open(os.path.join(OUT, 'index-report.json'), 'w'), ensure_ascii=False, indent=1)
    log('done', len(allE), 'entries;', sum(e['agree'] for e in allE), 'confirmed; cost', cost)


if __name__ == '__main__':
    main()
