"""Read each per-amud ArtScroll PDF twice by OCR (same recipe as Beitzah/Berakhot, 2026-12-09):
readA = scale 3, psm 4, eng+heb; readB = scale 3.5, psm 6, eng, binarized. agreement = share of readA's English words
matched in readB. Output: <out>/<amud>.json  (skips amudim already done)."""
import sys, os, re, glob, json, difflib, subprocess, tempfile
from concurrent.futures import ProcessPoolExecutor
from PIL import Image
PDF, T, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(OUT, exist_ok=True)
def ocr(path, scale, psm, lang, binar):
    im = Image.open(path).convert('L'); w, h = im.size
    c = im.crop((int(w*0.05), int(h*0.07), int(w*0.99), int(h*0.95)))
    c = c.resize((int(c.width*scale), int(c.height*scale)), Image.LANCZOS)
    if binar: c = c.point(lambda v: 255 if v > 170 else 0)
    fd, tp = tempfile.mkstemp(suffix='.png'); os.close(fd); c.save(tp)
    r = subprocess.run(['tesseract', tp, '-', '--psm', str(psm), '-l', lang], capture_output=True, text=True,
                       env={**os.environ, 'OMP_THREAD_LIMIT': '1'}).stdout
    os.remove(tp); return r
en = lambda s: re.findall(r"[A-Za-z’']{2,}", s.lower())
def amud(f):
    a = os.path.basename(f).split('-')[0]
    dst = f'{OUT}/{a}.json'
    if os.path.exists(dst): return a, None
    d = tempfile.mkdtemp()
    subprocess.run(['pdfimages', '-j', f, d + '/p'], check=True)
    A = B = ''
    for p in sorted(glob.glob(d + '/p-*')):
        A += ocr(p, 3, 4, 'eng+heb', False) + '\n'; B += ocr(p, 3.5, 6, 'eng', True) + '\n'
    subprocess.run(['rm', '-rf', d])
    x, y = en(A), en(B); sm = difflib.SequenceMatcher(None, x, y, autojunk=False)
    ag = round(sum(m.size for m in sm.get_matching_blocks()) / max(1, len(x)), 3)
    json.dump({'readA': A, 'readB': B, 'agreement': ag, 'tractate': T, 'amud': a}, open(dst, 'w'), ensure_ascii=False)
    return a, ag
fs = sorted(glob.glob(PDF + '/*.pdf'), key=lambda f: (int(re.match(r'\d+', os.path.basename(f)).group()), f))
with ProcessPoolExecutor(2) as ex:
    for a, ag in ex.map(amud, fs): 
        if ag is not None: print(a, ag, flush=True)
