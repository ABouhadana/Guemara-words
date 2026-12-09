#!/usr/bin/env python3
"""Turn the owner's full-quality Frank scans (two facing pages per file, colour JPEG 2000, from Google Drive
"Practical Dictionary Talmud_By page") into one image per printed page, at FULL resolution (no shrinking, no
black-and-white conversion).

Sheet n holds printed pages 2n (right half) and 2n+1 (left half).
Each page is saved as a 16-colour PNG (greys + the yellow of the comment bubbles), cropped to the printed
area plus a margin. The yellow comment bubbles are located by colour and listed in bubbles.json.

Usage: python3 scripts/frank_pages.py SHEETS_DIR OUT_DIR
"""
import json, os, re, sys
import numpy as np
from PIL import Image
from scipy import ndimage


def fold(g):
    """x of the fold between the two pages: middle of the widest ink-free band near the centre."""
    H, W = g.shape
    ink = (g[int(H * .1):int(H * .9)] < 110).mean(0)
    sm = np.convolve(ink, np.ones(15) / 15, 'same')
    lo, hi = int(W * .4), int(W * .6)
    best, i = (0, W // 2, W // 2), lo
    while i < hi:
        if sm[i] < 0.003:
            j = i
            while j < hi and sm[j] < 0.003:
                j += 1
            if j - i > best[0]:
                best = (j - i, i, j)
            i = j
        else:
            i += 1
    return (best[1] + best[2]) // 2


def bubbles(rgb):
    r, g, b = rgb[..., 0].astype(int), rgb[..., 1].astype(int), rgb[..., 2].astype(int)
    yellow = (r > 170) & (g > 150) & (b < 130) & (r - b > 80)
    lab, n = ndimage.label(ndimage.binary_dilation(yellow, iterations=6))
    out = []
    for sl in ndimage.find_objects(lab):
        y0, y1, x0, x1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
        if (y1 - y0) * (x1 - x0) > 1500:  # ignore specks
            out.append([int(x0), int(y0), int(x1), int(y1)])
    return out


def crop_box(g):
    """printed area (ink, ignoring the dark book edges) plus a margin."""
    H, W = g.shape
    ink = g < 110
    rows = np.where(ink[:, int(W * .1):int(W * .9)].mean(1) > 0.002)[0]
    cols = np.where(ink[int(H * .1):int(H * .9), :].mean(0) > 0.002)[0]
    m = 60
    y0, y1 = max(0, rows.min() - m), min(H, rows.max() + m)
    x0, x1 = max(0, cols.min() - m), min(W, cols.max() + m)
    return x0, y0, x1, y1


def main(src, out):
    os.makedirs(out, exist_ok=True)
    bfile = os.path.join(out, 'bubbles.json')
    allb = json.load(open(bfile)) if os.path.exists(bfile) else {}
    for f in sorted(os.listdir(src)):
        m = re.search(r'(\d+)\.jp2$', f)
        if not m:
            continue
        n = int(m.group(1))
        im = Image.open(os.path.join(src, f)).convert('RGB')
        rgb = np.array(im)
        g = np.array(im.convert('L'))
        x = fold(g)
        for page, (a, b) in ((2 * n, (x, g.shape[1])), (2 * n + 1, (0, x))):
            pg, prgb = g[:, a:b], rgb[:, a:b]
            # the dark edges of the book are not text: blank them before finding the printed area
            x0, y0, x1, y1 = crop_box(pg)
            pim = Image.fromarray(prgb[y0:y1, x0:x1])
            bb = bubbles(prgb[y0:y1, x0:x1])
            pim.quantize(16, method=Image.Quantize.MEDIANCUT).save(os.path.join(out, f'p{page:03d}.png'), optimize=True)
            allb[str(page)] = bb
            print(f'sheet {n} -> p{page}: {x1 - x0}x{y1 - y0}, {len(bb)} bubbles', flush=True)
    json.dump(allb, open(bfile, 'w'), indent=0, sort_keys=True)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
