"""Frank's Practical Talmud Dictionary: a picture of the whole entry each Lexique word is linked to.

Input (private repo): frank/hires/pNNN.png (full-resolution scans), frank/index.json (where each entry starts on its
page: page, column, y), results/lexicon-materials.json (the Frank entries linked to each word).

An entry runs from its headword to the next headword in reading order: right column top to bottom, then the left
column, then the next page (col 1 is the right column, col 0 the left one). Every piece is cut from the scan,
trimmed of blank paper, the running head, the page number and the black edge of the scan, and the pieces are joined
into one picture (no size limit).
 - An entry with no meaning of its own that only says "SEE: X" gets X's entry joined below it, under a thick line
   labelled "See: X".
 - Other "SEE:" references become buttons in the app (see: [{label, key}]); key is the target's "page|head", and
   the target's own picture is made too. One level only. A reference that matches no headword stays text (key null).

Output: public/data/crops/frank/pNNN-ORDER.jpg, the whole pages in crops/frank/pages/pNNN.jpg, and
public/data/crops/frank.json {"page|head": {file, w, h, pages: [{file, w, h, box}], see: [{label, key}], redirect?}}
(box: where the entry is on that page, fractions [x0, y0, x1, y1]).

Run: python3 scripts/frank_crops.py   (PRIVATE_DIR=../guemara-private by default), then scripts/lexicon-evidence.ts.
"""
import json
import os
import re
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(__file__))
from frank_index import columns  # noqa: E402  (page geometry, same as the index)

PRIVATE = os.environ.get('PRIVATE_DIR', '../guemara-private')
OUT = os.path.join('public', 'data', 'crops', 'frank')
TOP = 30  # px above the entry's first line
WIDTH = 900  # px of the saved picture
PAGE_W = 1000  # px of a whole page
GAP = 36  # px between two pieces of one entry (full resolution)
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'

_pages, _cols, _body = {}, {}, {}

# Headwords the index missed (found by eye on the pictures, 2026-12-13): (page, column, y on the full-resolution
# scan). They only stop the entry above them from running into them; they get no picture of their own.
MANUAL_HEADS = [
    (35, 0, 2310, 'אֲנָא דַּאֲמַרִי אֲפִילוּ לְר׳'), (28, 1, 3645, 'אֵלּוּ'), (141, 0, 2740, 'לֵימָא מְסַיְּיעָא לֵיהּ'),
    (260, 0, 2640, 'תְּנוּ'), (19, 0, 3580, 'אִיסְמַיָּה'), (231, 1, 2480, 'קַבָּלָה מִינֵּיהּ'),
    (76, 0, 2730, 'הָא דִּידֵיהּ הָא דְּרַבֵּיהּ'), (68, 0, 2890, 'דּוּקְיָא'), (224, 0, 3385, 'פְּרָט וּכְלָל'),
    (229, 0, 140, 'צְרִיכָא לְמֵימַר'), (125, 0, 1975, 'כְּלָל וּפְרָט וּכְלָל'),
]


def page(p):
    if p not in _pages:
        if len(_pages) > 6:
            _pages.clear()
        src = os.path.join(PRIVATE, 'frank', 'hires', f'p{p:03d}.png')
        _pages[p] = Image.open(src).convert('RGB') if os.path.exists(src) else None
    return _pages[p]


def cols(p):
    if p not in _cols:
        img = page(p)
        _cols[p] = columns(img) if img else []
    return _cols[p]


def ink_rows(g, x0, x1, y0, y1):
    """per row of g[y0:y1, x0:x1]: fraction of dark pixels."""
    return (g[y0:y1, x0:x1] < 140).mean(axis=1)


_gray = {}


def gray(p):
    """the page in grey, without the vertical lines (a rule between the columns, the edge of the scan) that would
    otherwise join every printed line into one block."""
    if p not in _gray:
        if len(_gray) > 6:
            _gray.clear()
        import cv2
        g = np.asarray(page(p).convert('L'))
        dark = (g < 140).astype(np.uint8)
        lines = cv2.morphologyEx(dark, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, 160)))
        lines = cv2.dilate(lines, cv2.getStructuringElement(cv2.MORPH_RECT, (7, 1)))
        g2 = g.copy()
        g2[lines > 0] = 255
        _gray[p] = g2
    return _gray[p]


def bands(r, minh=6, join=10):
    out, s = [], None
    for i, v in enumerate(r):
        if v > 0.0035 and s is None:
            s = i
        elif v <= 0.0035 and s is not None:
            out.append([s, i]); s = None
    if s is not None:
        out.append([s, len(r)])
    j = []
    for b in out:
        if j and b[0] - j[-1][1] < join:
            j[-1][1] = b[1]
        else:
            j.append(b)
    return [b for b in j if b[1] - b[0] >= minh]


_pnum = {}
FIRST = {}  # (page, col) -> y of the first headword the index has there


def page_number_cut(p):
    """y of the page number, looked for over the whole width (a lone short, narrow line low on the page), or None."""
    if p not in _pnum:
        g = gray(p)
        h, w = g.shape
        cut = None
        for cx0, cx1 in cols(p):
            bs = bands(ink_rows(g, cx0, cx1, 0, h))
            for i, b in enumerate(bs):
                if b[0] > h * 0.78 and 18 <= b[1] - b[0] < 60 and (i == 0 or b[0] - bs[i - 1][1] > 60):
                    xs = np.where((g[b[0]:b[1], cx0:cx1] < 140).any(axis=0))[0]
                    if len(xs) and xs[-1] - xs[0] < 0.2 * (cx1 - cx0) and (i + 1 == len(bs) or (g[bs[i + 1][0]:bs[i + 1][1], cx0:cx1] < 140).mean() > 0.5 or bs[i + 1][0] - b[1] > 80):
                        cut = b[0] - 2 if cut is None else min(cut, b[0] - 2)
                        break
        _pnum[p] = cut
    return _pnum[p]


def line_top(p, c, y):
    """top of the printed line the index's y falls in (the index's y can be lower than the top of a tall headword)."""
    g = gray(p)
    x0, x1 = cols(p)[c]
    y0 = max(0, y - 140)
    r = ink_rows(g, x0, x1, y0, y + 30)
    bs = bands(r, minh=3, join=1)
    for a, b in bs:
        if a + y0 <= y + 4 and b + y0 >= y - 4:
            # a dot of nikud just above the letters belongs to the line: step over gaps of a few px
            top = a
            for a2, b2 in reversed([x for x in bs if x[1] <= a]):
                if top - b2 <= 8 and b2 - a2 < 25:
                    top = a2
                else:
                    break
            t = top + y0 if top > 0 else y - 12
            return t if y - t <= 100 else y - 30
    return y


def body(p, c):
    """(top, bottom) of the text of column c on page p: below the running head, above the page number and the
    black edge of the scan."""
    if (p, c) in _body:
        return _body[(p, c)]
    g = gray(p)
    h = g.shape[0]
    x0, x1 = cols(p)[c]
    full = (g[:, x0:x1] < 140).mean(axis=1)
    bottom = h
    for y in range(int(h * 0.6), h - 30):  # the black band some scans have below the page (solid for 30+ rows)
        if full[y] > 0.6 and (full[y:y + 30] > 0.6).all():
            bottom = y
            while bottom > 0 and full[bottom - 1] > 0.05:  # the grey edge just above it
                bottom -= 1
            bottom = max(0, bottom - 4)
            break
    r = ink_rows(g, x0, x1, 0, bottom)
    bs = bands(r)
    top = 0
    while bs and bs[0][1] < h * 0.04 and (bs[0][1] < h * 0.02 or full[bs[0][0]:bs[0][1]].mean() > 0.4):  # dark edge of the scan above the page
        top = bs[0][1] + 2
        bs = bs[1:]
    W = x1 - x0

    def span(b):
        xs = np.where((g[b[0]:b[1], x0:x1] < 140).any(axis=0))[0]
        return (xs[0], xs[-1]) if len(xs) else (0, 0)
    lim = FIRST.get((p, c), h) - 50  # never above the first headword the index knows in this column
    while bs and bs[0][1] < min(h * 0.058, lim):  # running head (and a page number up there)
        top = bs[0][1] + 4
        bs = bs[1:]
    while bs and bs[0][1] < min(h * 0.09, lim):  # a centred running head a little lower
        a, b = span(bs[0])
        if a > 0.15 * W and W - b > 0.15 * W and b - a < 0.5 * W:
            top = bs[0][1] + 4
            bs = bs[1:]
        else:
            break
    pn = page_number_cut(p)
    if pn is not None:
        bottom = min(bottom, pn)
        bs = [x for x in bs if x[0] < pn]
    if bs:
        bottom = min(bottom, bs[-1][1] + 10)
    pn = page_number_cut(p)
    if pn is not None:
        bottom = min(bottom, pn)
    _body[(p, c)] = (top, bottom)
    return top, bottom


def trim(p, c, y0, y1):
    """narrow [y0, y1) to the rows with ink (+ a margin)."""
    g = gray(p)
    x0, x1 = cols(p)[c]
    r = ink_rows(g, x0, x1, y0, y1)
    ys = np.where(r > 0.002)[0]
    if not len(ys):
        return None
    return max(y0, y0 + ys[0] - 14), min(y1, y0 + ys[-1] + 16)


def order_key(e):
    return (e['page'], 0 if e['col'] == 1 else 1, e['y'])


def pieces(e, nxt):
    """the parts of entry e, up to the next headword nxt (None = end of the book), in reading order."""
    out = []
    p, c = e['page'], e['col']
    y = max(0, min(e['y'] - TOP, line_top(p, c, e['y']) - 12))
    for _ in range(6):  # never more than a few columns
        if page(p) is None or c >= len(cols(p)):
            break
        top, bot = body(p, c)
        y0 = max(y, top)
        end = bot
        last = nxt is not None and nxt['page'] == p and nxt['col'] == c
        if last:
            end = min(bot, line_top(p, c, nxt['y']) - 6)
        if not out:  # first piece: skip a bit of the line above the headword caught in the margin
            g = gray(p)
            x0, x1 = cols(p)[c]
            bs = bands(ink_rows(g, x0, x1, y0, min(end, e['y'] + 10)), minh=1, join=2)
            if bs and bs[0][0] <= 1 and y0 + bs[0][1] < line_top(p, c, e['y']) - 2:
                y0 = y0 + bs[0][1] + 2
        if end > y0 + 10:
            t = trim(p, c, y0, end)
            if t and (not out and True or t[1] - t[0] > 70):
                out.append((p, c, t[0], t[1]))
        if last or nxt is None:
            break
        # next column in reading order
        if c == 1 and len(cols(p)) > 1:
            c = 0
        else:
            p, c = p + 1, 1
        y = 0
        if nxt['page'] < p or (nxt['page'] == p and (0 if nxt['col'] == 1 else 1) < (0 if c == 1 else 1)):
            break
    return out


def join(parts, width=None):
    imgs = []
    for p, c, y0, y1 in parts:
        x0, x1 = cols(p)[c]
        im = page(p).crop((x0, y0, x1, y1))
        a = np.asarray(im.convert('L'))
        ink = (a < 140).sum(axis=0)
        Wc = a.shape[1]
        vert = (a < 140).mean(axis=0) > 0.35   # rules / scan edges don't count as text
        ink = np.where(vert, 0, ink)
        arr = None
        for side in ('right', 'left'):
            rng = range(Wc - 1, int(Wc * 0.82), -1) if side == 'right' else range(0, int(Wc * 0.18))
            run, cut = 0, None
            for x in rng:
                run = run + 1 if ink[x] <= 1 else 0
                if run >= 22:
                    cut = x
                    break
            if cut is not None:
                arr = np.asarray(im).copy() if arr is None else arr
                if side == 'right':
                    arr[:, cut:] = 255
                else:
                    arr[:, :cut + 1] = 255
        if arr is not None:
            im = Image.fromarray(arr)
            a = np.asarray(im.convert('L'))
        if a.shape[0] > 40:
            dark = (a < 120).mean(axis=0)
            arr = np.asarray(im).copy()
            for x in list(range(0, min(80, a.shape[1]))) + list(range(max(0, a.shape[1] - 80), a.shape[1])):
                if dark[x] > 0.6:
                    arr[:, max(0, x - 2):x + 3] = 255
            im = Image.fromarray(arr)
        imgs.append(im)
    W = width or max(i.width for i in imgs)
    H = sum(i.height for i in imgs) + GAP * (len(imgs) - 1)
    out = Image.new('RGB', (W, H), 'white')
    d = ImageDraw.Draw(out)
    y = 0
    for k, i in enumerate(imgs):
        if k:
            d.line([(W * 0.3, y - GAP // 2), (W * 0.7, y - GAP // 2)], fill=(205, 205, 205), width=3)  # piece from the next column / page
        out.paste(i, ((W - i.width) // 2 if i.width < W else 0, y))
        y += i.height + GAP
    return out


def see_line(W, label):
    h = 110
    im = Image.new('RGB', (W, h), 'white')
    d = ImageDraw.Draw(im)
    d.rectangle([0, 18, W, 30], fill=(60, 60, 60))
    f = ImageFont.truetype(FONT, 44)
    fh = ImageFont.truetype('/usr/share/fonts/truetype/freefont/FreeSerifBold.ttf', 56, layout_engine=ImageFont.Layout.RAQM)
    d.text((24, 46), 'See:', fill=(60, 60, 60), font=f)
    d.text((W - 24, 40), label, fill=(30, 30, 30), font=fh, anchor='ra', direction='rtl')
    return im


NIKUD = re.compile('[֑-ׇ]')


def norm(s):
    s = NIKUD.sub('', s or '')
    s = s.replace('*', '').replace('־', '-').replace('״', '"').replace('׳', "'")
    s = re.sub(r'\(.*?\)', '', s)
    s = re.sub(r'[\s\-\.…,;:!?"\'״]+', ' ', s).strip()
    return s


def heads_index(index):
    idx = {}
    for e in index:
        h = e.get('head') or ''
        keys = {norm(h)}
        for part in re.split(r'[/;,]', h):
            keys.add(norm(part))
        for k in keys:
            if k:
                idx.setdefault(k, []).append(e)
    return idx


PREFIX = re.compile(r'^(?:\*\s*)?(?:for an example\s*[—-]\s*)?(?:see(?: also| example under| note under)?:?\s*)', re.I)


def clean_ref(ref):
    r = PREFIX.sub('', ref.strip()).strip()
    r = re.split(r'\s+and\s+(?:its|the)\s+note', r)[0].strip()
    return r


def find_target(ref, idx, me):
    ref = clean_ref(ref)
    if not re.search('[\u05D0-\u05EA]', ref):
        return None, None  # "the next entry", a source reference...
    cands = [ref] + [x for x in re.split(r'[;,]', ref) if x.strip() != ref]
    cands += [re.sub(r'[()]', '', c) for c in cands if '(' in c]  # (וּ)מָה → וּמָה
    for cand in cands:
        k = norm(cand)
        if not k:
            continue
        hits = [x for x in idx.get(k, []) if x is not me]
        if not hits and k.startswith('ו'):
            hits = [x for x in idx.get(k[1:], []) if x is not me]
        if hits:
            return cand.strip(), hits[0]
    import difflib
    k = norm(ref)
    if len(k) >= 3:
        close = difflib.get_close_matches(k, [x for x in idx if abs(len(x) - len(k)) <= 2], n=1, cutoff=0.86)
        if close:
            hits = [x for x in idx[close[0]] if x is not me]
            if hits:
                return ref, hits[0]
    return None, None


def refs(e):
    raw = e.get('see2') if e.get('see2') is not None else e.get('see') or []
    out = []
    for r in raw:
        for x in r.split(';'):
            x = x.strip().rstrip('.')
            if x and x not in out:
                out.append(x)
    return out


def main():
    index = json.load(open(os.path.join(PRIVATE, 'frank', 'index.json')))['entries']
    mats = json.load(open(os.path.join(PRIVATE, 'results', 'lexicon-materials.json')))
    for e in index:
        k = (e['page'], e['col'])
        FIRST[k] = min(FIRST.get(k, 10 ** 6), e['y'])
    extra = [{'page': p, 'col': c, 'y': y, 'head': None, 'manual': h} for p, c, y, h in MANUAL_HEADS]
    seq = sorted(index + extra, key=order_key)
    pos = {id(e): i for i, e in enumerate(seq)}
    idx = heads_index(index)
    by_key = {(e['page'], e.get('head')): e for e in index}
    want = []
    for m in mats.values():
        for f in m.get('frank') or []:
            if (f['page'], f['headword']) not in want:
                want.append((f['page'], f['headword']))
    os.makedirs(os.path.join(OUT, 'pages'), exist_ok=True)
    out, missing, report = {}, [], {'redirect': [], 'see_unmatched': [], 'long': [], 'multi': []}

    def parts_of(e):
        i = pos[id(e)]
        return pieces(e, seq[i + 1] if i + 1 < len(seq) else None)

    def page_files(parts):
        pl = []
        for p in sorted({x[0] for x in parts}):
            pname = f'p{p:03d}.jpg'
            img = page(p)
            ph = round(img.height * PAGE_W / img.width)
            if not os.path.exists(os.path.join(OUT, 'pages', pname)):
                img.convert('L').resize((PAGE_W, ph), Image.LANCZOS).save(os.path.join(OUT, 'pages', pname), quality=62, optimize=True)
            boxes = []
            for q, c, y0, y1 in parts:
                if q == p:
                    x0, x1 = cols(p)[c]
                    boxes.append([round(x0 / img.width, 4), round(y0 / img.height, 4), round(x1 / img.width, 4), round(y1 / img.height, 4)])
            pl.append({'file': f'crops/frank/pages/{pname}', 'w': PAGE_W, 'h': ph, 'boxes': boxes})
        return pl

    def save(e, im):
        if im.width > WIDTH:
            im = im.resize((WIDTH, max(1, round(im.height * WIDTH / im.width))), Image.LANCZOS)
        name = f'p{e["page"]:03d}-{e.get("order", 0)}.jpg'
        im.save(os.path.join(OUT, name), quality=74, optimize=True)
        return name, im

    queue = list(want)
    done = set()
    while queue:
        page_no, head = queue.pop(0)
        key = f'{page_no}|{head}'
        if key in done:
            continue
        done.add(key)
        e = by_key.get((page_no, head))
        if e is None:
            missing.append(key)
            continue
        if page(page_no) is None or e['col'] >= len(cols(page_no)):
            missing.append(key + ' (no page)')
            continue
        parts = parts_of(e)
        if not parts:
            missing.append(key + ' (empty)')
            continue
        im = join(parts)
        allparts = list(parts)
        senses = e.get('senses2') or e.get('senses') or []
        rs = refs(e)
        see, redirect = [], None
        if not senses and rs:  # a pure redirect: the target entry goes below it
            label, t = find_target(rs[0], idx, e)
            if t is not None:
                tparts = parts_of(t)
                if tparts:
                    tim = join(tparts)
                    W = max(im.width, tim.width)
                    sl = see_line(W, label)
                    comb = Image.new('RGB', (W, im.height + sl.height + tim.height), 'white')
                    comb.paste(im, (0, 0)); comb.paste(sl, (0, im.height)); comb.paste(tim, (0, im.height + sl.height))
                    im = comb
                    allparts += tparts
                    redirect = {'label': label, 'key': f'{t["page"]}|{t["head"]}', 'y': im.height and (im.height - sl.height - tim.height + 40) / im.height}
                    report['redirect'].append(f'{key} -> {redirect["key"]}')
            rs = rs[1:] if redirect else rs
        for r in rs:
            label, t = find_target(r, idx, e)
            if t is not None:
                tk = f'{t["page"]}|{t["head"]}'
                see.append({'label': clean_ref(r), 'key': tk})
                if tk not in done:
                    queue.append((t['page'], t['head']))
            else:
                see.append({'label': clean_ref(r), 'key': None})
                report['see_unmatched'].append(f'{key}: {r}')
        name, im2 = save(e, im)
        rec = {'file': f'crops/frank/{name}', 'w': im2.width, 'h': im2.height, 'pages': page_files(allparts), 'see': see}
        if redirect:
            # where the "See:" line sits in the saved picture (fraction of its height): the app writes the label there
            rec['redirect'] = {'label': redirect['label'], 'key': redirect['key'], 'y': round(redirect['y'], 4)}
        out[key] = rec
        if len({(p, c) for p, c, *_ in parts}) > 1:
            report['multi'].append(key)
        if im2.height > 2.2 * im2.width:
            report['long'].append(f'{key} ({im2.height}px)')
    json.dump(out, open(os.path.join('public', 'data', 'crops', 'frank.json'), 'w'), ensure_ascii=False, indent=0)
    json.dump(report, open('/tmp/frank_report.json', 'w'), ensure_ascii=False, indent=1)
    print(len(out), 'pictures (', len(want), 'linked );', len(missing), 'not found:', missing[:20])
    print({k: len(v) for k, v in report.items()})


if __name__ == '__main__':
    main()
