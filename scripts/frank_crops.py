"""Frank's Practical Talmud Dictionary: a picture of the entry each Lexique word is linked to, for the badge panel of
the verification screen (owner's decision, 2026-12-11: the crops are shown to everyone in the app).

Input (private repo): frank/hires/pNNN.png (full-resolution scans), frank/index.json (where each entry starts on its
page: page, column, y), results/lexicon-materials.json (the Frank entries linked to each word).
Output: public/data/crops/frank/pNNN-ORDER.jpg, the whole pages in crops/frank/pages/pNNN.jpg, and
public/data/crops/frank.json {"page|head": {file, w, h, page, pw, ph, box}} (box: where the entry is on the page, 0-1).

Run: python3 scripts/frank_crops.py   (PRIVATE_DIR=../guemara-private by default)
An entry is cut from its first line to the next entry of the same column (at most MAX_H pixels), on the full width
of its column. Pages whose columns cannot be found are skipped (the panel then shows the text only).
"""
import json
import os
import sys

from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from frank_index import columns  # noqa: E402  (page geometry, same as the index)

PRIVATE = os.environ.get('PRIVATE_DIR', '../guemara-private')
OUT = os.path.join('public', 'data', 'crops', 'frank')
MAX_H = 1400  # px on the full-resolution page (an entry longer than this is cut, "Full page" shows the rest)
TOP = 30  # px above the entry's first line
WIDTH = 760  # px of the saved picture (phone width x2)
PAGE_W = 1000  # px of a whole page


def main():
    index = json.load(open(os.path.join(PRIVATE, 'frank', 'index.json')))['entries']
    mats = json.load(open(os.path.join(PRIVATE, 'results', 'lexicon-materials.json')))
    by_page = {}
    for e in index:
        by_page.setdefault(e['page'], []).append(e)
    want = {}
    for m in mats.values():
        for f in m.get('frank') or []:
            want[(f['page'], f['headword'])] = True
    os.makedirs(OUT, exist_ok=True)
    out, missing = {}, []
    cols_cache = {}
    for (page, head) in sorted(want):
        entries = by_page.get(page, [])
        e = next((x for x in entries if x.get('head') == head), None)
        if e is None:
            missing.append(f'{page}|{head}')
            continue
        src = os.path.join(PRIVATE, 'frank', 'hires', f'p{page:03d}.png')
        if not os.path.exists(src):
            missing.append(f'{page}|{head} (no page)')
            continue
        img = Image.open(src).convert('RGB')
        if page not in cols_cache:
            cols_cache[page] = columns(img)
        cols = cols_cache[page]
        if e['col'] >= len(cols):
            missing.append(f'{page}|{head} (column)')
            continue
        x0, x1 = cols[e['col']]
        nxt = sorted(x['y'] for x in entries if x['col'] == e['col'] and x['y'] > e['y'] + 20)
        y0 = max(0, e['y'] - TOP)
        y1 = min(img.height, (nxt[0] - 8) if nxt else img.height, e['y'] + MAX_H)
        crop = img.crop((x0, y0, x1, y1))
        if crop.width > WIDTH:
            crop = crop.resize((WIDTH, max(1, round(crop.height * WIDTH / crop.width))), Image.LANCZOS)
        name = f'p{page:03d}-{e.get("order", 0)}.jpg'
        crop.save(os.path.join(OUT, name), quality=72, optimize=True)
        # the whole page too ("Full page ›"), with where the entry is on it (fractions of the page)
        pname = f'p{page:03d}.jpg'
        if not os.path.exists(os.path.join(OUT, 'pages', pname)):
            os.makedirs(os.path.join(OUT, 'pages'), exist_ok=True)
            pg = img.convert('L').resize((PAGE_W, round(img.height * PAGE_W / img.width)), Image.LANCZOS)
            pg.save(os.path.join(OUT, 'pages', pname), quality=62, optimize=True)
        box = [round(v, 4) for v in (x0 / img.width, y0 / img.height, x1 / img.width, y1 / img.height)]
        out[f'{page}|{head}'] = {'file': f'crops/frank/{name}', 'w': crop.width, 'h': crop.height,
                                 'page': f'crops/frank/pages/{pname}', 'pw': PAGE_W, 'ph': round(img.height * PAGE_W / img.width), 'box': box}
    json.dump(out, open(os.path.join('public', 'data', 'crops', 'frank.json'), 'w'), ensure_ascii=False, indent=0)
    print(len(out), 'crops;', len(missing), 'not found:', missing[:20])


if __name__ == '__main__':
    main()
