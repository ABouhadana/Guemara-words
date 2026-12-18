#!/usr/bin/env python3
"""Frank's dictionary for the Lexique 500 (rules agreed with the owner, 2026-12-10, private doc source-review).

1. Headwords: every unconfirmed headword of the index is read again, blind, enlarged 2x: two models on the sharp
   scan and one on the clean copy. Confirmed only if the three reads are identical (under a yellow bubble the clean
   copy decides and the sharp reads must agree with it where they see).
2. Links between a Lexique word and a Frank entry, found by code (first rule that applies):
   exact    letters + vowels identical (a dagesh on בגדכפת at the START of a word is ignored)
   form     the word is one of the verb forms printed in the entry's grammar note, in two independent reads
   --- the following are only candidates; the meaning check decides ---
   sound    same letters, vowels that sound alike (qamats/patach, tsere/segol)
   prefix   a prefix (ו ד ה ב ל כ מ ש) before the entry, the rest keeping exactly its vowels
   spelling one silent ו/י more or less, vowels otherwise identical
   inside   the Lexique expression inside a longer Frank expression (letters), or a bold sub-expression of an entry
   Several entries for the same word (homographs) also go to the meaning check, which picks one.
3. Entries: every linked or candidate entry is read in full twice more (two models, blind): senses, grammar note,
   bold sub-expressions with their meanings. A sense counts only if two reads agree.
4. Meaning check (two models, BLIND to the Lexique's meaning): is the Frank entry the word used in the Gemara
   sentences (Sefaria Aramaic + English)? "same" by both → linked; "different" by both → not; else → owner.
5. Missed entries: every "SEE: X" reference not found among the headwords, and breaks in alphabetical order.
Output (private): results/lexicon-frank.json (per word + equivalence table + owner list), results/frank-anomalies.json.
Env: ANTHROPIC_API_KEY, PRIVATE_DIR, CLAUDE_MODEL (Sonnet), JUDGE_MODEL (Opus).
WORDLIST=additions (see scripts/wordlist.ts): the proposed additions (PRIVATE_DIR/additions/candidates-178.tsv, ids
"add:w001"), linked by their listed form, else by their Bavli form; their sentences come from
results/additions/lexicon-info.json (scripts/lexicon.ts); output in results/additions only. The Frank index is read
but NOT rewritten (its re-reads are in the cache anyway), so the Core's inputs stay as they are. CAP_USD (default 130,
shared with the next scripts of the run through SPEND_FILE) stops the run cleanly.
DRY_RUN=1: no API call; prints what would be read and an estimated cost.
"""
import hashlib, json, os, re, sys, unicodedata, itertools
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
import frank_index as fi  # noqa: E402

PRIVATE = fi.PRIVATE
HERE = os.path.dirname(__file__)
WORDLIST = os.environ.get('WORDLIST', 'core').strip() or 'core'
if WORDLIST not in ('core', 'additions'):
    sys.exit(f'WORDLIST must be "core" or "additions" (got "{WORDLIST}")')
ADDITIONS = WORDLIST == 'additions'
DRY_RUN = os.environ.get('DRY_RUN') == '1'
RES = os.path.join(PRIVATE, 'results', (os.environ.get('RESULTS_SUB') or 'additions').strip() or 'additions') if ADDITIONS else os.path.join(PRIVATE, 'results')  # RESULTS_SUB: see wordlist.ts
OUT = os.path.join(RES, 'lexicon-frank.json')


def additions():
    """the proposed additions (same file and ids as scripts/wordlist.ts)"""
    f = os.environ.get('ADDITIONS_FILE') or os.path.join(PRIVATE, 'additions', 'candidates-178.tsv')
    lines = [l for l in open(f, encoding='utf-8-sig').read().splitlines() if l.strip()]
    head = [h.strip() for h in lines[0].split('\t')]
    out = []
    for l in lines[1:]:
        c = dict(zip(head, [x.strip() for x in l.split('\t')]))
        he = unicodedata.normalize('NFC', c['he'])
        out.append({'n': 'add:' + c['id'], 'he': he, 'en': c.get('en', ''), 'search': unicodedata.normalize('NFC', c.get('bavli_form') or '') or he})
    return out


if ADDITIONS:
    LEX = additions()
    INFO = json.load(open(os.path.join(RES, 'lexicon-info.json')))['words']   # made by WORDLIST=additions scripts/lexicon.ts
else:
    LEX = json.load(open(os.path.join(HERE, '..', 'src', 'data', 'lexique-500.json')))['words']
    INFO = json.load(open(os.path.join(HERE, '..', 'public', 'data', 'lexicon.json')))['words']
    # Core words whose card shows the Gemara's form (owner, 17 Dec 2026): that form is searched too, like the additions' Bavli form
    for _w in LEX:
        _gf = INFO.get(str(_w['n']), {}).get('gemaraForm')
        if _gf:
            _w['search'] = unicodedata.normalize('NFC', _gf)
    # LEX_WORDS = "170,240,…" (Core): only these words are linked/checked; every other word keeps its saved result
    ONLY_N = {int(x) for x in os.environ.get('LEX_WORDS', '').replace(' ', '').split(',') if x.isdigit()} if ',' in os.environ.get('LEX_WORDS', '') else set()
    if ONLY_N:
        LEX = [w for w in LEX if w['n'] in ONLY_N]
INDEX = json.load(open(os.path.join(PRIVATE, 'frank', 'index.json')))['entries']
PRE = 'ודהבלכמש'
HEB = 'א-ת'


# ---------- spelling ----------
def vf(s):
    """letters, vowel points, dagesh, shin/sin dots (no cantillation, stress mark, *, numbers)."""
    s = unicodedata.normalize('NFC', s or '')
    s = re.sub(r'[^ְ-ׇֽֿׁׂא-ת ]', '', s)
    return re.sub(r'\s+', ' ', s).strip()


def cons(s):
    return re.sub(r'[^א-ת ]', '', vf(s)).translate(str.maketrans('ךםןףץ', 'כמנפצ'))


def dag(s):
    """a dagesh on בגדכפת at the start of a word is ignored (it depends on the word before)."""
    return ' '.join(re.sub(r'^([בגדכפת])ּ', r'\1', w) for w in vf(s).split())


SND = str.maketrans({'ָ': 'ַ', 'ֶ': 'ֵ', 'ֲ': 'ַ', 'ֳ': 'ַ', 'ֱ': 'ֵ'})


def snd(s):
    return dag(s).translate(SND)


def bare(s):
    return re.sub(r'[וי](?![ְ-ּׁׂ])', '', dag(s))


def noyv(s):
    """owner rule 17 Dec 2026: every combination with/without yud and vav. Frank is voweled, so the other letters keep
    their vowels (same sound: kamatz = patach, segol = tsere; dagesh ignored); yud and vav are dropped with their marks.
    Test 18 Dec: with letters only, 108 links and many were other words (מְעִילָה -> מַעֲלֶה, שְׁבוּת -> שַׁבָּת)."""
    t = snd(s).replace('\u05bc', '')                      # dagesh / shuruk dot
    t = re.sub('[\u05d5\u05d9][\u05b0-\u05c7]*', '', t)  # yud/vav with their marks (holam, a vowel on the yud...)
    t = re.sub('\u05b0(?= |$)', '', t)                     # a final sheva
    return t.translate(str.maketrans('ךםןףץ', 'כמנפצ'))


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


def strip_prefix(t, k):
    w = t.split()
    first, n, i = w[0], 0, 0
    while i < len(first) and n < k:
        if 'א' <= first[i] <= 'ת':
            if first[i] not in PRE:
                return None
            n += 1
        i += 1
    while i < len(first) and not ('א' <= first[i] <= 'ת'):
        i += 1
    rest = first[i:]
    if len(re.findall(f'[{HEB}]', rest)) < 2:
        return None
    return dag(' '.join([rest] + w[1:]))


# ---------- images ----------
def enlarge(img):
    return img.resize((img.width * 2, img.height * 2), Image.LANCZOS)


import functools, threading
_lock = threading.Lock()


@functools.lru_cache(maxsize=6)   # full-size scans are large: keep only a few pages in memory (work goes page by page)
def _page(p):
    hires = Image.open(os.path.join(fi.HIRES_DIR, f'p{p:03d}.png')).convert('RGB')
    clean = Image.open(os.path.join(fi.CLEAN_DIR, f'p{p:03d}.png')).convert('L')
    hc, cc = fi.columns(hires), fi.columns(clean)
    (ht, hb), (ct, cb) = fi.text_rows(hires, hc[0][0], hc[1][1]), fi.text_rows(clean, cc[0][0], cc[1][1])
    return hires, clean, hc, cc, (lambda y: ct + (y - ht) * (cb - ct) / max(1, hb - ht))


def page(p):
    with _lock:
        return _page(p)


PROMPT_HEAD = fi.RULES + '\n' + fi.VOWELS + """
This image shows one bold headword line of the dictionary, enlarged. Copy that bold line exactly (only bold forms).
Do the letter-by-letter vowel check silently: write nothing but the JSON. Reply only with JSON: {"head": "..."}"""


def locate_clean(hires, clean, hcol, ccol, y, guess):
    """the same headword line in the clean copy, found by matching the image (the linear height mapping of run 1
    was often off by one or two entries, so the clean read saw the neighbouring headword)."""
    import numpy as np
    (x0, x1), (cx0, cx1) = hcol, ccol
    s = (cx1 - cx0) / max(1, x1 - x0)
    h = max(10, int(85 * s))
    a = np.asarray(hires.crop((x0, y - 10, x1, y + 75)).convert('L').resize((cx1 - cx0, h)), dtype=np.float32)
    a = (a - a.mean()) / (a.std() + 1e-6)
    c = np.asarray(clean.crop((cx0, 0, cx1, clean.size[1])), dtype=np.float32)
    g = int(guess)
    best = (-1.0, g)
    for yy in range(max(0, g - 400), max(0, min(c.shape[0] - h, g + 400)), 2):
        b = c[yy:yy + h]
        b = (b - b.mean()) / (b.std() + 1e-6)
        sc = float((a * b).mean())
        if sc > best[0]:
            best = (sc, yy)
    return (best[1] if best[0] >= 0.15 else g - 10), h


def reread(e):
    """headword line read again, enlarged, blind: two models on the sharp scan, one on the clean copy."""
    try:
        hires, clean, hc, cc, tomap = page(e['page'])
    except FileNotFoundError:
        return None, {}
    x0, x1 = hc[e['col']]
    sharp = enlarge(fi.window(hires, x0 + (x1 - x0) // 3, x1, e['y'] - 10, e['y'] + 75))
    cx0, cx1 = cc[e['col']]
    cy, ch = locate_clean(hires, clean, (x0, x1), (cx0, cx1), e['y'], tomap(e['y']))
    soft = enlarge(fi.window(clean, cx0 + (cx1 - cx0) // 3, cx1, cy - 8, cy + ch + 8))
    r = {}
    for name, img, colour, model in (('S1', sharp, True, fi.MODEL), ('S2', sharp, True, fi.JUDGE), ('K', soft, False, fi.JUDGE)):
        # room for the answer even if the model writes its check first (300 tokens cut most answers in run 1)
        r[name] = (fi.json_object(fi.ask([fi.image_part(img, colour), {'type': 'text', 'text': PROMPT_HEAD}], 1200, f'frank2-head-{name}', model)).get('head') or '').strip()
    a, b, k = vf(r['S1']), vf(r['S2']), vf(r['K'])
    ok = bool(k) and (a == b == k if not e.get('bubble') else (k == b and (a == k or not a)))
    return (r['K'] if ok else None), r


PROMPT_ENTRY = fi.RULES + """
This image shows one column of the page starting at the entry whose bold headword line is at the top. Transcribe THAT
entry only (stop at the next bold headword line at the right edge). Copy Hebrew exactly, with every vowel mark.
Reply only with JSON:
{"head": "the bold headword line", "grammar": "the grammar note exactly (forms with their labels), or null",
 "senses": [{"n": 1, "en": "bold English gloss exactly", "he": "Hebrew equivalent or null"}],
 "sub": [{"he": "a bold Hebrew/Aramaic expression explained INSIDE the entry", "en": "its English explanation"}],
 "see": ["SEE references exactly"]}"""


def read_entry(e, model, tag):
    hires, clean, hc, cc, tomap = page(e['page'])
    x0, x1 = hc[e['col']]
    nxt = [z['y'] for z in INDEX if z['page'] == e['page'] and z['col'] == e['col'] and z['y'] > e['y'] + 40]
    y1 = min(nxt, default=hires.size[1]) + 20
    img = fi.window(hires, x0, x1, e['y'] - 20, min(y1, e['y'] + 1500))
    if img.width * img.height > fi.MAX_PX:
        f = (fi.MAX_PX / (img.width * img.height)) ** 0.5
        img = img.resize((int(img.width * f), int(img.height * f)), Image.LANCZOS)
    return fi.json_object(fi.ask([fi.image_part(img, True), {'type': 'text', 'text': PROMPT_ENTRY}], 3000, f'frank2-entry-{tag}', model))


def words_of(s):
    return set(w for w in re.findall(r"[a-z']+", (s or '').lower()) if len(w) > 2 and w not in {'the', 'and', 'for', 'with', 'that', 'this', 'one', 'not'})


def same_gloss(a, b):
    A, B = words_of(a), words_of(b)
    return bool(A and B) and len(A & B) / min(len(A), len(B)) >= 0.5


def agreed_senses(reads):
    """senses of the first read that another read also gives (a sense counts only if two reads agree)."""
    main = reads[0].get('senses') or []
    others = [r.get('senses') or [] for r in reads[1:]]
    return [s for s in main if any(any(same_gloss(s.get('en'), o.get('en')) for o in ol) for ol in others)]


# ---------- meaning check (blind to the Lexique's meaning) ----------
def sentences(n):
    out = []
    for c in (INFO.get(str(n), {}).get('contexts') or [])[:3]:
        he = c['he'][:c['hlStart']] + '⟦' + c['he'][c['hlStart']:c['hlEnd']] + '⟧' + c['he'][c['hlEnd']:]
        out.append({'ref': c['ref'], 'aramaic': he[max(0, c['hlStart'] - 160): c['hlEnd'] + 180], 'english': re.sub(r'<(?!/?b>)[^>]+>', '', c['enHtml'])[:700]})
    return out


def check_prompt(word, sents, cands):
    return f"""You decide whether entries of a Talmud dictionary (Frank, "The Practical Talmud Dictionary") explain a given word or expression as it is used in the Gemara. The word is marked ⟦ ⟧ in the Aramaic sentences below (the English is the Koren-Steinsaltz translation, literal part in <b>bold</b>).
The dictionary may spell it a little differently (vowels, a prefix, a verb form, a longer expression containing it, an expression explained inside another entry). Different spelling is fine if it is the SAME word or expression; it is a DIFFERENT word if its meaning cannot be the meaning of the marked word in these sentences (e.g. a homograph, a root that only looks alike, a longer expression whose meaning does not hold for the marked words alone).
For each candidate answer "same", "different" or "unclear", and if "same" give the number of the sense that fits the sentences and quote that sense exactly.
Reply only with JSON: [{{"id": 1, "verdict": "same|different|unclear", "sense": 1, "quote": "..."}}]

Word: {word}
Sentences: {json.dumps(sents, ensure_ascii=False)}
Candidates: {json.dumps(cands, ensure_ascii=False)}"""


def json_array(text):
    m = re.search(r'\[.*\]', text or '', re.S)
    try:
        return json.loads(m.group(0)) if m else []
    except Exception:
        return []


def meaning_check(n, word, cands):
    sents = sentences(n)
    if not sents:
        return {c['id']: ('unclear', None, None, 'no Gemara sentence') for c in cands}
    p = check_prompt(word, sents, cands)
    a = {x.get('id'): x for x in json_array(fi.ask([{'type': 'text', 'text': p}], 1500, 'frank2-check-1', fi.JUDGE))}
    b = {x.get('id'): x for x in json_array(fi.ask([{'type': 'text', 'text': p}], 1500, 'frank2-check-2', fi.MODEL))}
    out = {}
    for c in cands:
        x, y = a.get(c['id'], {}), b.get(c['id'], {})
        vx, vy = x.get('verdict'), y.get('verdict')
        if vx == vy == 'same':
            out[c['id']] = ('same', x.get('sense'), x.get('quote'), 'two models')
        elif vx == vy == 'different':
            out[c['id']] = ('different', None, None, 'two models')
        else:
            out[c['id']] = ('unclear', x.get('sense'), x.get('quote'), f'models: {vx} / {vy}')
    return out


# ---------- spend cap (additions) ----------
class CapReached(Exception):
    pass


CAP = float(os.environ.get('CAP_USD') or 130)
SPEND_FILE = os.environ.get('SPEND_FILE') or ''
SPENT_EARLIER = float(open(SPEND_FILE).read().strip() or 0) if SPEND_FILE and os.path.exists(SPEND_FILE) else 0.0


def spent():
    return sum(u['in'] / 1e6 * fi.PRICE.get(u['model'], (3, 15))[0] + u['out'] / 1e6 * fi.PRICE.get(u['model'], (3, 15))[1] for u in fi.usage.values())


def save_spend():
    if SPEND_FILE:
        open(SPEND_FILE, 'w').write(f'{SPENT_EARLIER + spent():.4f}')


if ADDITIONS:
    _ask = fi.ask

    def _capped_ask(content, max_tokens, step, model):
        """fi.ask, but a call that is not in the cache is refused once the run's cap is reached (or in a dry run)"""
        key = hashlib.sha1(json.dumps([model, max_tokens, content], sort_keys=True).encode()).hexdigest()
        if not os.path.exists(os.path.join(fi.CACHE, key[:2], key + '.json')):
            if DRY_RUN:
                raise RuntimeError('DRY_RUN: no API call')
            if SPENT_EARLIER + spent() >= CAP:
                raise CapReached()
        return _ask(content, max_tokens, step, model)
    fi.ask = _capped_ask


# ---------- main ----------
def head_of(e):
    return e['head'] if e.get('agree') else (e.get('judge') or e.get('readE') or e.get('readC') or e.get('readA') or '')


def main():
    if not fi.KEY and not DRY_RUN:
        sys.exit('ANTHROPIC_API_KEY missing')
    # 1. every unconfirmed headword read again
    # FRANK_REREAD=all: every unconfirmed headword; default: only those that could be a Lexique word (same letters,
    # with or without a prefix, inside a longer expression) — the rest waits for the daf cards
    lex_cons = {cons(w['he'].replace('?', '').replace('!', '')) for w in LEX}
    lex_cons |= {cons(w['search']) for w in LEX if w.get('search')}   # additions' Bavli form; Core: the Gemara form (gemaraForm)
    lex_cons |= {c[1:] for c in lex_cons if len(c) > 3 and c[0] in PRE} | {c[2:] for c in lex_cons if len(c) > 4 and c[0] in PRE and c[1] in PRE}
    def relevant(e):
        fs = {cons(f) for f in forms(head_of(e))}
        return any(f in lex_cons or any(f' {l} ' in f' {f} ' for l in lex_cons if len(l) > 2) for f in fs)
    todo = sorted((e for e in INDEX if not e.get('agree') and (os.environ.get('FRANK_REREAD') == 'all' or relevant(e))), key=lambda e: e['page'])
    fi.log(f'{len(todo)} unconfirmed headwords: read again')
    if DRY_RUN:   # no re-read: the links below are those of the headwords confirmed so far
        rr = [(None, e.get('reread') or {}) for e in todo]
    else:
        with ThreadPoolExecutor(6) as ex:
            rr = list(ex.map(reread, todo))
    newly = 0
    for e, (head, reads) in zip(todo, rr):
        e['reread'] = reads
        if head:
            e['head'], e['agree'], e['settledBy'] = head, True, 'stage 2 re-read (3 identical reads)'
            newly += 1
    fi.log(f'{newly} more headwords confirmed')
    # entries whose first letter does not fit their page (after up to two prefix letters): mostly Hebrew
    # equivalents read as headwords (נִזְכַּר, הִצְטָרֵף on an א page). They never link to a word.
    raw = lambda h: cons(h).replace(' ', '')
    dom = {}
    for p in range(1, 268):
        first = [raw(head_of(e)) for e in INDEX if e['page'] == p and raw(head_of(e))]
        if first:
            from collections import Counter
            dom[p] = {Counter(f[:1] for f in first).most_common(1)[0][0], Counter(re.sub(r'^ו(?=..)', '', f)[:1] for f in first).most_common(1)[0][0]}
    def fits(e):
        k = raw(head_of(e))
        if not k:
            return True
        ps = set().union(*(dom.get(e['page'] + d, set()) for d in (-1, 0, 1)))
        for i in range(3):
            if k[i:i + 1] in ps:
                return True
            if k[i:i + 1] not in 'לקשדמכבואה':
                break
        return False
    for e in INDEX:
        e['suspect'] = not fits(e)
    fi.log(f"{sum(e['suspect'] for e in INDEX)} entries do not fit their page (excluded from links)")
    conf = [e for e in INDEX if e.get('agree') and not e['suspect']]

    # 2. links found by code
    byF, byS, byB, byC, byY = {}, {}, {}, {}, {}
    for e in conf:
        for f in forms(e['head']):
            byY.setdefault(noyv(f), []).append(e)
            byF.setdefault(dag(f), []).append(e)
            byS.setdefault(snd(f), []).append(e)
            byB.setdefault(bare(f), []).append(e)
            byC.setdefault(cons(f), []).append((f, e))
    gram = {}
    for e in conf:
        for tok in re.findall(f'[{HEB}ְ-ׇ]+(?: [{HEB}ְ-ׇ]+)?', e.get('grammar') or ''):
            for t in {tok, tok.split()[0]}:
                gram.setdefault(dag(t), []).append(e)
    links, form_of = {}, {}
    for w in LEX:
        # the listed form; for an addition whose listed form links nothing, its Bavli form (Core: the listed form only)
        for form in [w['he']] + ([w['search']] if w.get('search') and w['search'] != w['he'] else []):
            form_of[w['n']] = form
            t = vf(form.replace('?', '').replace('!', ''))
            d, c = dag(t), cons(t)
            L = []
            if byF.get(d):
                L = [('exact', e) for e in byF[d]]
            elif gram.get(d):
                L = [('form', e) for e in gram[d]]
            elif byS.get(snd(t)):
                L = [('sound', e) for e in byS[snd(t)]]
            else:
                r = next((x for x in (strip_prefix(t, 1), strip_prefix(t, 2)) if x and byF.get(x)), None)
                if r:
                    L = [('prefix', e) for e in byF[r]]
                elif byB.get(bare(t)):
                    L = [('spelling', e) for e in byB[bare(t)]]
                # owner rule 17 Dec: only if still not found, every combination with/without yud and vav (vowels of the
                # other letters kept, see noyv). Not combined with removing a prefix: test 18 Dec, that linked other
                # words (מַשְׁמָעוּת -> מָעוֹת, מַעֲשֵׂר -> עַשֵּׂר). Every such link still goes through the meaning check below.
                elif len(re.sub('[וי ]', '', cons(t))) >= 3 and byY.get(noyv(t)):
                    L = [('yud-vav', e) for e in byY[noyv(t)]]
                else:
                    s = f' {c} '
                    L = [('inside', e) for k, lst in byC.items() if s in f' {k} ' and k != c for f, e in lst][:4]
            if L:
                break
        uniq, seen = [], set()
        for kind, e in L:
            if (e['page'], e['order']) not in seen:
                seen.add((e['page'], e['order']))
                uniq.append((kind, e))
        links[w['n']] = uniq

    # 3. entries read in full twice more (senses, grammar, bold sub-expressions)
    need = dict(sorted({(e['page'], e['order']): e for L in links.values() for _, e in L}.items()))
    if DRY_RUN:
        return dry_run(todo, links, need)
    fi.log(f'{len(need)} entries read in full (two models)')

    def two_reads(e):
        return read_entry(e, fi.JUDGE, 'opus'), read_entry(e, fi.MODEL, 'sonnet')
    try:
        with ThreadPoolExecutor(6) as ex:
            full = dict(zip(need, ex.map(two_reads, need.values())))
    except CapReached:
        return cap_stop('reading the entries')
    for k, e in need.items():
        r1, r2 = full[k]
        prev = {'senses': e.get('senses') or []}
        e['senses2'] = agreed_senses([r1, r2, prev])
        e['senses_reads'] = {'A': prev['senses'], 'opus': r1.get('senses'), 'sonnet': r2.get('senses')}
        e['grammar2'] = [r1.get('grammar'), r2.get('grammar')]
        e['sub'] = r1.get('sub') or []
        e['see2'] = r1.get('see') or e.get('see') or []
    # a verb form counts only if both new reads of the grammar note print it identically
    for n, L in links.items():
        t = dag(form_of[n].replace('?', '').replace('!', ''))   # the form that was linked (Core: the listed form)
        links[n] = [(k, e) for k, e in L if k != 'form' or all(t in {dag(x) for x in re.findall(f'[{HEB}ְ-ׇ]+', g or '')} for g in e['grammar2'])]
    # bold sub-expressions: candidates for Lexique words without a link yet
    subs = {}
    for e in need.values():
        for s in e.get('sub') or []:
            if s.get('he'):
                subs.setdefault(cons(s['he']), []).append((e, s))
    for w in LEX:
        if not links[w['n']] and subs.get(cons(w['he'].replace('?', '').replace('!', ''))):
            links[w['n']] = [('inside', e) for e, _ in subs[cons(w['he'].replace('?', '').replace('!', ''))]][:3]

    # 4. meaning check for every link that is not a single exact/form entry
    result, table, owner = {}, [], []

    def check_word(w):
        L = links[w['n']]
        if not L:
            return w['n'], []
        sure = len(L) == 1 and L[0][0] in ('exact', 'form')
        out = []
        if sure:
            k, e = L[0]
            out.append((k, e, 'same', None, None, 'code'))
            return w['n'], out
        cands = [{'id': i + 1, 'headword': e['head'], 'page': e['page'], 'grammar': (e.get('grammar2') or [None])[0],
                  'senses': e.get('senses2') or e.get('senses') or [], 'expressions_inside': e.get('sub') or []} for i, (k, e) in enumerate(L)]
        v = meaning_check(w['n'], w['he'], cands)
        for i, (k, e) in enumerate(L):
            out.append((k, e) + v[i + 1])
        return w['n'], out
    try:
        with ThreadPoolExecutor(6) as ex:
            checked = dict(ex.map(check_word, LEX))
    except CapReached:
        return cap_stop('the meaning check')
    for w in LEX:
        rows = checked[w['n']]
        same = [r for r in rows if r[2] == 'same']
        status = 'linked' if same else 'unclear' if any(r[2] == 'unclear' for r in rows) else 'none'
        entries = []
        for k, e, verdict, sense, quote, how in same:
            senses = e.get('senses2') if e.get('senses2') is not None else []
            entries.append({'page': e['page'], 'head': e['head'], 'kind': k, 'sense': sense, 'senses': senses, 'grammar': (e.get('grammar2') or [None])[0],
                            'see': e.get('see2') or [], 'decidedBy': how})
            table.append({'n': w['n'], 'lexique': w['he'], 'frank': e['head'], 'page': e['page'], 'kind': k, 'decidedBy': how, 'sense': sense, 'evidence': quote})
        near = [{'page': e['page'], 'head': e['head'], 'kind': k, 'why': how} for k, e, verdict, sense, quote, how in rows if verdict != 'same']
        if status == 'unclear':
            owner.append({'n': w['n'], 'lexique': w['he'], 'candidates': near})
        result[w['n']] = {'he': w['he'], 'status': status, 'entries': entries, 'near': near}

    # 5. missed entries: SEE references not found, breaks in alphabetical order
    heads = {cons(f) for e in conf for f in forms(e['head'])}
    def found(ref):
        fs = [cons(f) for f in forms(ref)]
        return any(f in heads or any(f' {f} ' in f' {h} ' for h in heads) for f in fs if f)
    missing_see = sorted({(e['page'], r.strip()) for e in INDEX for s in (e.get('see') or []) for r in re.split(r'[;,]', s)
                          if len(cons(r).replace(' ', '')) > 1 and not found(r)})
    alpha = []
    seq = sorted(conf, key=lambda e: (e['page'], e['col'], e['y']))
    for a, b in zip(seq, seq[1:]):
        key = lambda h: re.sub(r'^ו(?=..)', '', cons(h).replace(' ', ''))   # Frank files וְ- forms under the next letter
        ca, cb = key(a['head']), key(b['head'])
        if ca and cb and ca[0] > cb[0] and b['page'] - a['page'] <= 1:
            alpha.append({'page': b['page'], 'after': a['head'], 'head': b['head']})
    json.dump({'seeNotFound': [{'page': p, 'see': s} for p, s in missing_see], 'alphabetBreaks': alpha,
               'suspectHeadwords': [{'page': e['page'], 'head': head_of(e)} for e in INDEX if e.get('suspect')]},
              open(os.path.join(RES, 'frank-anomalies.json'), 'w'), ensure_ascii=False, indent=1)

    # the index keeps the new confirmations (re-reads) for later use; not from an additions run (the Core's input stays
    # as it is; the additions' re-reads are kept in the cache)
    if not ADDITIONS:
        json.dump({'entries': INDEX}, open(os.path.join(PRIVATE, 'frank', 'index.json'), 'w'), ensure_ascii=False)
    counts = {}
    for v in result.values():
        counts[v['status']] = counts.get(v['status'], 0) + 1
    by_kind = {}
    for r in table:
        by_kind[r['kind']] = by_kind.get(r['kind'], 0) + 1
    cost = {s: round(u['in'] / 1e6 * fi.PRICE[u['model']][0] + u['out'] / 1e6 * fi.PRICE[u['model']][1], 2) for s, u in fi.usage.items()}
    if not ADDITIONS and ONLY_N and os.path.exists(OUT):
        # partial Core run: merge into the saved file, every other word unchanged
        prev = json.load(open(OUT))
        result = {**prev.get('words', {}), **{str(k): v for k, v in result.items()}}
        table = [r for r in prev.get('equivalences', []) if r['n'] not in ONLY_N] + table
        owner = [r for r in prev.get('owner', []) if (r.get('n') if isinstance(r, dict) else None) not in ONLY_N] + owner
        counts = {}
        for v in result.values():
            counts[v['status']] = counts.get(v['status'], 0) + 1
    json.dump({'counts': counts, 'linksByRule': by_kind, 'newlyConfirmed': newly, 'cost': cost, 'costTotal': round(sum(cost.values()), 2),
               'words': result, 'equivalences': table, 'owner': owner}, open(OUT, 'w'), ensure_ascii=False, indent=1)
    fi.log('Lexique words in Frank:', counts, 'links by rule:', by_kind, f'SEE not found {len(missing_see)}, alphabet breaks {len(alpha)}', f'cost ${sum(cost.values()):.2f}')
    if ADDITIONS:
        save_spend()


def cap_stop(where):
    """additions: the cap was reached; every answer paid is in the cache, the next run continues from there"""
    save_spend()
    fi.log(f'cap of ${CAP:.0f} reached during {where} (${SPENT_EARLIER + spent():.2f} spent in this run): stopped; '
           'results/additions/lexicon-frank.json not written. Run again to continue (answers already paid come from the cache).')


# DRY_RUN: price per call estimated from the Frank index run (frank/index-report.json: sonnet ≈ 1,000 tokens in and
# 300 out per image read, opus the same) and from text prompts of the meaning check (≈ 1,500 in, 300 out)
EST = {'reread': 0.006 + 0.03 + 0.03, 'entry': 0.06 + 0.012, 'check': 0.045 + 0.009}


def dry_run(todo, links, need):
    sure = sum(1 for L in links.values() if len(L) == 1 and L[0][0] in ('exact', 'form'))
    check = sum(1 for L in links.values() if L and not (len(L) == 1 and L[0][0] in ('exact', 'form')))
    old_rr = sum(1 for e in todo if e.get('reread'))
    old_full = sum(1 for e in need.values() if e.get('senses_reads'))
    kinds = {}
    for L in links.values():
        for k, _ in L:
            kinds[k] = kinds.get(k, 0) + 1
    new_rr, new_full = len(todo) - old_rr, len(need) - old_full
    cost = new_rr * EST['reread'] + new_full * EST['entry'] + check * EST['check']
    fi.log(f'DRY RUN ({WORDLIST}) - frank_lexicon.py, no API call')
    fi.log(f'  words: {len(LEX)} · with a Gemara sentence for the meaning check: {sum(1 for w in LEX if (INFO.get(str(w["n"]), {}).get("contexts") or []))}')
    fi.log(f'  unconfirmed headwords that could be these words: {len(todo)} to re-read (3 reads each), {old_rr} of them already re-read for the Core (cache)')
    fi.log(f'  links by code (before the re-reads): {sum(1 for L in links.values() if L)} words linked, {sure} sure (one exact/form entry); by rule {kinds}')
    fi.log(f'  entries read in full (2 reads): {len(need)}, {old_full} already read for the Core (cache) · meaning checks (2 reads): {check} words')
    worst = len(todo) * EST['reread'] + len(need) * EST['entry'] + check * EST['check']
    fi.log(f'  ESTIMATED COST frank_lexicon.py: about ${cost:.0f} (new re-reads {new_rr} x ${EST["reread"]:.3f}, new entries {new_full} x ${EST["entry"]:.3f}, checks {check} x ${EST["check"]:.3f}; more if the re-reads confirm more headwords)')
    fi.log(f'  if the Core\'s image answers are not found in the cache (they are keyed by the exact image bytes, which can change with another Pillow version): about ${worst:.0f}')


if __name__ == '__main__':
    try:
        main()
    except CapReached:
        cap_stop('the re-reads')
