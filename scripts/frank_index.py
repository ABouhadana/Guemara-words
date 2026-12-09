#!/usr/bin/env python3
"""Build the private index of Frank's Practical Talmud Dictionary from the page images.

Two different scans of the book are used, so that a misreading caused by one scan is not repeated:
  clean = private/frank/clean (the owner's clean copy, no comment bubbles, 200 dpi)
  drive = private/frank/pages (the sharper Drive scans, with yellow comment bubbles)
Read A: clean scan, 2 columns x 2 rows; Claude transcribes every entry (headword with exact vowels,
        grammar line, numbered senses, first line of the explanation, SEE references).
Read B: Drive scan, 2 columns x 3 rows; Claude lists only the headwords, with exact vowels.
Read C: clean scan, 2 columns x 4 rows, enlarged 2x; Claude lists only the headwords and is told to look at
        each vowel mark (qamats vs patach, tsere vs segol, hiriq, shva, dagesh).
A headword is confirmed only when all three reads give the identical string (letters AND vowels).
Otherwise a judge (stronger model) sees the enlarged column from both scans; its reading is confirmed only if
it also equals at least two of the three reads. Anything else stays unconfirmed (for the owner).

Everything stays in the private repo; answers are cached in private/cache/frank so a re-run only pays for
what changed.

Env: ANTHROPIC_API_KEY, PRIVATE_DIR (default private), FRANK_PAGES (e.g. "1-267" or "40-45"),
     CLAUDE_MODEL (reads A and B), JUDGE_MODEL (disagreements).
"""
import base64, hashlib, io, json, os, re, sys, time, unicodedata, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

PRIVATE = os.environ.get('PRIVATE_DIR', 'private')
PAGES_DIR = os.path.join(PRIVATE, 'frank', 'pages')   # Drive scans (bubbles)
CLEAN_DIR = os.path.join(PRIVATE, 'frank', 'clean')   # clean copy (no bubbles)
OUT = os.path.join(PRIVATE, 'frank')
CACHE = os.path.join(PRIVATE, 'cache', 'frank')
KEY = os.environ.get('ANTHROPIC_API_KEY', '').strip()
MODEL = os.environ.get('CLAUDE_MODEL', 'claude-sonnet-5-5')
JUDGE = os.environ.get('JUDGE_MODEL', 'claude-opus-5-5')
VOWEL = os.environ.get('VOWEL_MODEL', '') or MODEL
PRICE = {'claude-sonnet-5-5': (3, 15), 'claude-opus-5-5': (15, 75)}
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


def gutter(img, fallback=False):
    """x (fraction of width) of the white gap between the two columns. The page images include the book's
    inner margin, so the gap is near 0.58 on odd pages and 0.48 on even pages, never at the middle."""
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


def tiles(img, cols, rows, overlap=0.06, page=0, clean=False, scale=1):
    """cols must be 2: one tile column per printed column, cut in the white gap between them."""
    w, h = img.size
    g = gutter(img)
    m = 0.012
    if g is None:
        # no clean white gap (skewed page or a note across both columns): cut at the emptiest line, with more overlap
        g, m = (gutter(img, True) or 0.5) if clean else (0.585 if page % 2 else 0.48), 0.03
    spans = [(0, min(w, int(w * (g + m)))), (max(0, int(w * (g - m))), w)]
    out = []
    for c in range(cols):
        x0, x1 = spans[c]
        for r in range(rows):
            y0 = max(0, int(h * (r / rows - (overlap if r else 0))))
            y1 = min(h, int(h * ((r + 1) / rows + (overlap if r < rows - 1 else 0))))
            t = img.crop((x0, y0, x1, y1)).convert('L')
            if scale != 1:
                t = t.resize((t.width * scale, t.height * scale), Image.LANCZOS)
            out.append(((c, r), t))
    return out


def png64(img):
    b = io.BytesIO()
    img.convert('L').save(b, 'PNG', optimize=True)
    return base64.b64encode(b.getvalue()).decode()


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


RULES = """This is part of a page of Frank, "The Practical Talmud Dictionary". Each entry has a Hebrew/Aramaic headword in large bold type at the right, sometimes followed by variant forms, a grammar note (e.g. prt., inf., fut., the root in parentheses), then numbered English senses in bold, each often with a Hebrew equivalent, examples, notes and a SEE line.
Copy every Hebrew headword EXACTLY as printed: every letter, every vowel point and dagesh, the * and superscript numbers, slashes and semicolons between forms. Never add, drop or normalize a vowel. If a vowel is not legible, write the letter followed by ? (e.g. ב?ע).
Ignore comment bubbles (small speech-bubble shapes) if any; if one covers part of a headword, mark the hidden letters with ?."""

PROMPT_A = RULES + """
Transcribe every entry whose headword appears in this image. Reply only with a JSON array:
[{"head": "headword exactly", "forms": "other forms on the headword line, exactly, or null", "grammar": "grammar note as printed or null",
  "senses": [{"n": 1, "en": "bold English gloss exactly", "he": "Hebrew equivalent exactly or null"}],
  "explanation": "first sentence of the explanatory text, or null", "see": ["SEE references exactly"],
  "cut": true if the entry continues beyond the bottom of the image}]
If the image starts in the middle of an entry, add one item {"head": null, "continues": true, "senses": [...]} for the visible part."""

PROMPT_B = RULES + """
List only the headwords (the large bold Hebrew words that begin entries) visible in this image, top to bottom, exactly as printed.
Reply only with a JSON array of strings."""


PROMPT_C = RULES + """
List only the headwords (the large bold Hebrew words that begin entries) visible in this enlarged image, top to bottom.
Look at every letter's vowel marks one by one before writing it. Easily confused, so check each time:
qamats (a small T under the letter) vs patach (a flat line); tsere (two dots side by side) vs segol (three dots) vs shva (two dots one above the other);
hiriq (one dot below) vs no vowel; holam (dot above) vs shuruq (dot inside vav); dagesh (dot inside the letter) present or not; shin vs sin dot.
Write exactly what is printed, even if it looks unusual. Reply only with a JSON array of strings."""


def strip_marks(s):
    return re.sub(r'[֑-ׇ*¹²³\d]', '', s or '').strip()


def suspicious(h):
    if '?' in h:
        return 'unreadable mark'
    if not re.match(r'^[\u05D0-\u05EA(]', h):
        return 'does not start with a letter (cut off?)'
    return None


def read_page(p):
    clean = Image.open(os.path.join(CLEAN_DIR, f'p{p:03d}.png'))
    drive_f = os.path.join(PAGES_DIR, f'p{p:03d}.png')
    a_entries, b_heads, c_heads = [], [], []
    for (c, r), t in tiles(clean, 2, 2, page=p, clean=True):
        content = [{'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/png', 'data': png64(t)}},
                   {'type': 'text', 'text': PROMPT_A}]
        for e in json_array(ask(content, 6000, 'frank-read-A', MODEL)):
            if isinstance(e, dict):
                e['tile'] = [c, r]
                a_entries.append(e)
    if os.path.exists(drive_f):
        for (c, r), t in tiles(Image.open(drive_f), 2, 3, 0.1, page=p):
            content = [{'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/png', 'data': png64(t)}},
                       {'type': 'text', 'text': PROMPT_B}]
            b_heads += [h for h in json_array(ask(content, 1500, 'frank-read-B', MODEL)) if isinstance(h, str)]
    for (c, r), t in tiles(clean, 2, 4, 0.08, page=p, clean=True, scale=2):
        content = [{'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/png', 'data': png64(t)}},
                   {'type': 'text', 'text': PROMPT_C}]
        c_heads += [h for h in json_array(ask(content, 1500, 'frank-read-C', VOWEL)) if isinstance(h, str)]
    return p, a_entries, b_heads, c_heads


def merge(p, a_entries, b_heads, c_heads):
    """One entry per headword; keep the fullest reading of an entry seen in two overlapping tiles."""
    by = {}
    for e in a_entries:
        h = (e.get('head') or '').strip()
        if not h:
            continue
        score = len(json.dumps(e.get('senses') or [], ensure_ascii=False)) + (0 if e.get('cut') else 50)
        if h not in by or score > by[h][0]:
            by[h] = (score, e)
    bset = set(x.strip() for x in b_heads)
    cset = set(x.strip() for x in c_heads)
    bbase, cbase = {}, {}
    for x in bset:
        bbase.setdefault(strip_marks(x), set()).add(x)
    for x in cset:
        cbase.setdefault(strip_marks(x), set()).add(x)
    out = []
    for h, (_, e) in by.items():
        agree = h in bset and h in cset and suspicious(h) is None
        out.append({'page': p, 'head': h, 'bare': strip_marks(h), 'forms': e.get('forms'), 'grammar': e.get('grammar'),
                    'senses': e.get('senses') or [], 'explanation': e.get('explanation'), 'see': e.get('see') or [],
                    'agree': agree, 'settledBy': 'three reads' if agree else None,
                    'readA': h, 'readB': sorted(bbase.get(strip_marks(h), set())), 'readC': sorted(cbase.get(strip_marks(h), set()))})
    seen = {strip_marks(h) for h in by}
    missing_in_a = sorted(x for x in bset | cset if strip_marks(x) not in seen)
    return out, missing_in_a


JUDGE_PROMPT = RULES + """
Three careful readings of this column (two different scans of the same page are shown, enlarged) disagree on how some headwords are printed. For each item, look at the images, check every vowel mark (qamats vs patach, tsere vs segol vs shva, hiriq, holam, dagesh, shin/sin dot) and write the headword exactly as printed. If the two scans seem to differ, follow the clearer one. Reply only with a JSON array: [{"i": 0, "head": "exactly as printed"}]
Items: """


def judge(p, disputed):
    clean = tiles(Image.open(os.path.join(CLEAN_DIR, f'p{p:03d}.png')), 2, 1, page=p, clean=True, scale=2)
    drive_f = os.path.join(PAGES_DIR, f'p{p:03d}.png')
    drive = tiles(Image.open(drive_f), 2, 1, page=p) if os.path.exists(drive_f) else []
    fixed = {}
    for k, ((c, _), t) in enumerate(clean):
        items = [{'i': i, 'reading_A': d['readA'], 'reading_B': d['readB'], 'reading_C': d['readC']} for i, d in enumerate(disputed)]
        imgs = [t] + ([drive[k][1]] if k < len(drive) else [])
        content = [{'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/png', 'data': png64(x)}} for x in imgs]
        content.append({'type': 'text', 'text': JUDGE_PROMPT + json.dumps(items, ensure_ascii=False)})
        for r in json_array(ask(content, 2000, 'frank-judge', JUDGE)):
            if isinstance(r, dict) and isinstance(r.get('i'), int) and r.get('head'):
                fixed.setdefault(r['i'], []).append(r['head'].strip())
    return fixed


def main():
    if not KEY:
        sys.exit('ANTHROPIC_API_KEY missing')
    pages = [p for p in page_range() if os.path.exists(os.path.join(CLEAN_DIR, f'p{p:03d}.png'))]
    log('pages', len(pages))
    index, report = [], {}
    with ThreadPoolExecutor(3) as ex:
        results = list(ex.map(read_page, pages))
    for p, a, b, c in results:
        entries, missing = merge(p, a, b, c)
        disputed = [e for e in entries if not e['agree']]
        if disputed:
            fixed = judge(p, disputed)
            for i, e in enumerate(disputed):
                votes = fixed.get(i, [])
                pick = votes[0] if votes else None
                e['judge'] = pick
                # confirmed only if the judge's reading also equals at least two of the three reads
                n = (pick == e['readA']) + (pick in e['readB']) + (pick in e['readC']) if pick else 0
                if pick and suspicious(pick) is None and n >= 2:
                    e['head'], e['bare'], e['agree'], e['settledBy'] = pick, strip_marks(pick), True, 'judge + 2 reads'
        for e in entries:
            if suspicious(e['head']):
                e['flag'] = suspicious(e['head'])
        # one entry per headword after the judge's corrections (keep the confirmed / fuller one)
        uniq = {}
        for e in entries:
            k = e['head']
            if k not in uniq or (e['agree'], len(json.dumps(e['senses'], ensure_ascii=False))) > (uniq[k]['agree'], len(json.dumps(uniq[k]['senses'], ensure_ascii=False))):
                uniq[k] = e
        entries = list(uniq.values())
        index += entries
        report[p] = {'entries': len(entries), 'agree': sum(e['agree'] for e in entries), 'notInReadA': missing}
        log(f'p{p}', report[p]['entries'], 'entries', report[p]['entries'] - report[p]['agree'], 'unconfirmed')
    os.makedirs(OUT, exist_ok=True)
    old = json.load(open(os.path.join(OUT, 'index.json'))) if os.path.exists(os.path.join(OUT, 'index.json')) else {'entries': []}
    keep = [e for e in old['entries'] if e['page'] not in set(pages)]
    allE = sorted(keep + index, key=lambda e: (e['page'], e['head']))
    cost = {k: round(v['in'] / 1e6 * PRICE.get(v['model'], (3, 15))[0] + v['out'] / 1e6 * PRICE.get(v['model'], (3, 15))[1], 2) for k, v in usage.items()}
    json.dump({'source': 'Frank, The Practical Talmud Dictionary (private working index; read A + C from the clean copy, read B from the Drive scans)', 'entries': allE},
              open(os.path.join(OUT, 'index.json'), 'w'), ensure_ascii=False, indent=0)
    json.dump({'pages': report, 'usage': usage, 'cost': cost,
               'totals': {'entries': len(allE), 'confirmed': sum(e['agree'] for e in allE)}},
              open(os.path.join(OUT, 'index-report.json'), 'w'), ensure_ascii=False, indent=1)
    log('done', len(allE), 'entries;', sum(e['agree'] for e in allE), 'confirmed; cost', cost)


if __name__ == '__main__':
    main()
