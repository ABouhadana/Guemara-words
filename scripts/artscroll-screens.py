"""Screen-by-screen check of the ArtScroll recordings (2026-12-13), run by scripts/artscroll-check.py's procedure:
for every per-amud PDF (screens of the recording), and every screen:
 - near: share of the screen's 5-word sequences (tesseract English OCR) found in the text read from the amud (readA +
   readB, and the neighbouring amudim). Under 0.2 = the screen was not read; 0.2-0.35 = weak reading.
 - not on screens (artscroll-not-on-screens.json): a stretch of 60+ words of the reading found on none of the
   amud's screens: the PDF lacks a screen that the reading had (the picture is missing, not the text).
 - swipe: the screen was captured while the page was turning (text shifted left, its left edge cut off): the
   words cut off are lost, that part of the amud must be recorded again.
Results are added to results/artscroll-screens.json (amudim already there are skipped; delete a key to redo it).

Run: PDF_DIR=<folder with the per-amud PDFs from Drive> PRIVATE_DIR=../guemara-private python3 scripts/artscroll-screens.py
"""
import glob, gzip, json, os, re
from multiprocessing import Pool
import numpy as np
import pypdf
import pytesseract

PDF = os.environ.get('PDF_DIR', '/home/claude/crop')
PRIVATE = os.environ.get('PRIVATE_DIR', '../guemara-private')
ART = os.path.join(PRIVATE, 'artscroll')
OUT = os.path.join(PRIVATE, 'results', 'artscroll-screens.json')
GAPS = os.path.join(PRIVATE, 'results', 'artscroll-not-on-screens.json')  # reading text found on no screen
TEXTS = os.path.join(PRIVATE, 'results', 'artscroll-screen-text.json.gz')  # OCR of each screen, for later checks
TOP = 270  # app bar


def words(s): return re.findall(r"[a-z]{3,}", s.lower())
def shingles(w, k=5): return {' '.join(w[i:i + k]) for i in range(len(w) - k + 1)}


def reading(T, d):
    f = f'{ART}/{T}/{d}.json'
    if not os.path.exists(f): return ''
    j = json.load(open(f)); return j['readA'] + ' ' + j['readB']


def nb(d):
    n, s = int(d[:-1]), d[-1]
    return [f'{n-1}b' if s == 'a' else f'{n}a', f'{n}b' if s == 'a' else f'{n+1}a']


def key(f):
    d, t = os.path.basename(f)[:-4].split('-')
    return {'Berachos': 'Berakhot', 'Beitzah': 'Beitzah', 'Kiddushin': 'Kiddushin'}[t], d


def one(f):
    T, d = key(f)
    own = shingles(words(reading(T, d)))
    near = own | set().union(*[shingles(words(reading(T, x))) for x in nb(d)])
    res, texts = [], []
    for i, im in enumerate([i.image.convert('L') for p in pypdf.PdfReader(f).pages for i in p.images]):
        a = np.asarray(im); h = a.shape[0]
        body = a[TOP + 30:int(h * 0.92)] < 120
        xs = np.where(body.mean(0) > 0.002)[0]; rows = int((body.mean(1) > 0.002).sum())
        x0, x1 = (int(xs[0]), int(xs[-1])) if len(xs) else (-1, -1)
        swipe = rows > 30 and x0 <= 116 and x1 < 1850  # normal screens: text from x≈132 to the right edge
        txt = pytesseract.image_to_string(im.crop((0, TOP, im.width, int(h * 0.93))), lang='eng')
        sh = shingles(words(txt))
        texts.append(txt)
        res.append({'screen': i + 1, 'n': len(sh), 'own': round(len(sh & own) / max(1, len(sh)), 3),
                    'near': round(len(sh & near) / max(1, len(sh)), 3), 'x0': x0, 'x1': x1, 'swipe': swipe})
    # the other way round: parts of the reading that are on none of the screens = a screen missing from the PDF
    on_screens = set().union(*[shingles(words(t)) for t in texts]) if texts else set()
    rw = words(json.load(open(f'{ART}/{T}/{d}.json'))['readA']) if os.path.exists(f'{ART}/{T}/{d}.json') else []
    miss, run, start = [], 0, 0
    for i in range(len(rw) - 4):
        if ' '.join(rw[i:i + 5]) in on_screens:
            if run >= 60: miss.append({'words': run, 'at': round(start / max(1, len(rw)), 2), 'text': ' '.join(rw[start:start + 14])})
            run = 0
        else:
            if run == 0: start = i
            run += 1
    if run >= 60: miss.append({'words': run, 'at': round(start / max(1, len(rw)), 2), 'text': ' '.join(rw[start:start + 14])})
    return f'{T} {d}', {'screens': res, 'not_on_screens': miss, 'texts': texts}


if __name__ == '__main__':
    out = json.load(open(OUT)) if os.path.exists(OUT) else {}
    gaps = json.load(open(GAPS)) if os.path.exists(GAPS) else {}
    texts = json.loads(gzip.open(TEXTS, 'rt').read()) if os.path.exists(TEXTS) else {}
    out = {k: v for k, v in out.items() if k in gaps}  # redo amudim checked before the reverse check existed
    fs = [f for f in sorted(glob.glob(f'{PDF}/*-Berachos.pdf') + glob.glob(f'{PDF}/*-Beitzah.pdf') + glob.glob(f'{PDF}/*-Kiddushin.pdf'))
          if ' '.join(key(f)) not in out and os.path.exists(f'{ART}/{key(f)[0]}/{key(f)[1]}.json')]
    with Pool(2) as pool:
        for k, r in pool.imap_unordered(one, fs):
            out[k] = r['screens']; gaps[k] = r['not_on_screens']; texts[k] = r['texts']
            print(k, [(x['screen'], x['near'], 'SWIPE' if x['swipe'] else '') for x in r['screens']], r['not_on_screens'] or '', flush=True)
            json.dump(out, open(OUT, 'w'), indent=0); json.dump(gaps, open(GAPS, 'w'), indent=0)
            gzip.open(TEXTS, 'wt').write(json.dumps(texts))
