#!/usr/bin/env python3
"""Build the private index of Frank's Practical Talmud Dictionary from the page images.

Read A: each page cut into 2 columns x 2 rows; Claude transcribes every entry (headword with exact vowels,
grammar line, numbered senses, first line of the explanation, SEE references).
Read B: the same page cut differently (2 columns x 3 rows); Claude lists only the headwords, with exact vowels.
A headword counts as confirmed only when both reads give the identical string (letters AND vowels).
Disagreements go to a third look (stronger model) that sees the column and chooses or corrects.

Everything stays in the private repo: pages in private/frank/pages, results in private/frank/, answers cached
in private/cache/frank so a re-run only pays for what changed.

Env: ANTHROPIC_API_KEY, PRIVATE_DIR (default private), FRANK_PAGES (e.g. "1-267" or "40-45"),
     CLAUDE_MODEL (reads A and B), JUDGE_MODEL (disagreements).
"""
import base64, hashlib, io, json, os, re, sys, time, unicodedata, urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

PRIVATE = os.environ.get('PRIVATE_DIR', 'private')
PAGES_DIR = os.path.join(PRIVATE, 'frank', 'pages')
OUT = os.path.join(PRIVATE, 'frank')
CACHE = os.path.join(PRIVATE, 'cache', 'frank')
KEY = os.environ.get('ANTHROPIC_API_KEY', '').strip()
MODEL = os.environ.get('CLAUDE_MODEL', 'claude-sonnet-5-5')
JUDGE = os.environ.get('JUDGE_MODEL', 'claude-opus-5-5')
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


def gutter(img):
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
    return (x0 + (best[1] + best[2]) // 2) / w if best[0] / w >= 0.01 else None


def tiles(img, cols, rows, overlap=0.06, page=0):
    """cols must be 2: one tile column per printed column, cut in the white gap between them."""
    w, h = img.size
    g = gutter(img) or (0.585 if page % 2 else 0.48)
    spans = [(0, min(w, int(w * (g + 0.012)))), (max(0, int(w * (g - 0.012))), w)]
    out = []
    for c in range(cols):
        x0, x1 = spans[c]
        for r in range(rows):
            y0 = max(0, int(h * (r / rows - (overlap if r else 0))))
            y1 = min(h, int(h * ((r + 1) / rows + (overlap if r < rows - 1 else 0))))
            out.append(((c, r), img.crop((x0, y0, x1, y1))))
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
Ignore yellow comment bubbles (they appear as small speech-bubble shapes)."""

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


def strip_marks(s):
    return re.sub(r'[֑-ׇ*¹²³\d]', '', s or '').strip()


def suspicious(h):
    if '?' in h:
        return 'unreadable mark'
    if not re.match(r'^[\u05D0-\u05EA(]', h):
        return 'does not start with a letter (cut off?)'
    return None


def read_page(p):
    img = Image.open(os.path.join(PAGES_DIR, f'p{p:03d}.png'))
    a_entries, b_heads = [], []
    for (c, r), t in tiles(img, 2, 2, page=p):
        content = [{'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/png', 'data': png64(t)}},
                   {'type': 'text', 'text': PROMPT_A}]
        for e in json_array(ask(content, 6000, 'frank-read-A', MODEL)):
            if isinstance(e, dict):
                e['tile'] = [c, r]
                a_entries.append(e)
    for (c, r), t in tiles(img, 2, 3, 0.1, page=p):
        content = [{'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/png', 'data': png64(t)}},
                   {'type': 'text', 'text': PROMPT_B}]
        b_heads += [h for h in json_array(ask(content, 1500, 'frank-read-B', MODEL)) if isinstance(h, str)]
    return p, a_entries, b_heads


def merge(p, a_entries, b_heads):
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
    bbase = {}
    for x in bset:
        bbase.setdefault(strip_marks(x), set()).add(x)
    out = []
    for h, (_, e) in by.items():
        agree = h in bset and suspicious(h) is None
        alt = sorted(bbase.get(strip_marks(h), set()) - {h})
        out.append({'page': p, 'head': h, 'bare': strip_marks(h), 'forms': e.get('forms'), 'grammar': e.get('grammar'),
                    'senses': e.get('senses') or [], 'explanation': e.get('explanation'), 'see': e.get('see') or [],
                    'agree': agree, 'readB': alt if not agree else []})
    missing_in_a = sorted(x for x in bset if strip_marks(x) not in {strip_marks(h) for h in by})
    return out, missing_in_a


JUDGE_PROMPT = RULES + """
Two careful readings of this column disagree on how some headwords are printed. For each item, look at the image and write the headword exactly as printed (letters, vowels, dagesh, marks). Reply only with a JSON array: [{"i": 0, "head": "exactly as printed"}]
Items: """


def judge(p, disputed):
    img = Image.open(os.path.join(PAGES_DIR, f'p{p:03d}.png'))
    fixed = {}
    for (c, _), t in tiles(img, 2, 1, page=p):
        items = [{'i': i, 'reading_A': d['head'], 'reading_B': d['readB']} for i, d in enumerate(disputed)]
        content = [{'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/png', 'data': png64(t)}},
                   {'type': 'text', 'text': JUDGE_PROMPT + json.dumps(items, ensure_ascii=False)}]
        for r in json_array(ask(content, 2000, 'frank-judge', JUDGE)):
            if isinstance(r, dict) and isinstance(r.get('i'), int) and r.get('head'):
                fixed.setdefault(r['i'], []).append(r['head'].strip())
    return fixed


def main():
    if not KEY:
        sys.exit('ANTHROPIC_API_KEY missing')
    pages = [p for p in page_range() if os.path.exists(os.path.join(PAGES_DIR, f'p{p:03d}.png'))]
    log('pages', len(pages))
    index, report = [], {}
    with ThreadPoolExecutor(3) as ex:
        results = list(ex.map(read_page, pages))
    for p, a, b in results:
        entries, missing = merge(p, a, b)
        disputed = [e for e in entries if not e['agree']]
        if disputed:
            fixed = judge(p, disputed)
            for i, e in enumerate(disputed):
                votes = fixed.get(i, [])
                pick = votes[0] if votes else None
                e['judge'] = pick
                # confirmed if the judge's reading equals one of the two reads
                if pick and suspicious(pick) is None and (pick == e['head'] or pick in e['readB']):
                    e['head'], e['bare'], e['agree'], e['settledBy'] = pick, strip_marks(pick), True, 'judge'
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
        report[p] = {'entries': len(entries), 'agree': sum(e['agree'] for e in entries), 'onlyInReadB': missing}
        log(f'p{p}', report[p]['entries'], 'entries', report[p]['entries'] - report[p]['agree'], 'unconfirmed')
    os.makedirs(OUT, exist_ok=True)
    old = json.load(open(os.path.join(OUT, 'index.json'))) if os.path.exists(os.path.join(OUT, 'index.json')) else {'entries': []}
    keep = [e for e in old['entries'] if e['page'] not in set(pages)]
    allE = sorted(keep + index, key=lambda e: (e['page'], e['head']))
    cost = {k: round(v['in'] / 1e6 * PRICE.get(v['model'], (3, 15))[0] + v['out'] / 1e6 * PRICE.get(v['model'], (3, 15))[1], 2) for k, v in usage.items()}
    json.dump({'source': 'Frank, The Practical Talmud Dictionary (private working index)', 'entries': allE},
              open(os.path.join(OUT, 'index.json'), 'w'), ensure_ascii=False, indent=0)
    json.dump({'pages': report, 'usage': usage, 'cost': cost,
               'totals': {'entries': len(allE), 'confirmed': sum(e['agree'] for e in allE)}},
              open(os.path.join(OUT, 'index-report.json'), 'w'), ensure_ascii=False, indent=1)
    log('done', len(allE), 'entries;', sum(e['agree'] for e in allE), 'confirmed; cost', cost)


if __name__ == '__main__':
    main()
