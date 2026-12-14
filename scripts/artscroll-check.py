"""ArtScroll check (2026-12-13): run after every new recording / new reading, before publishing.

Two questions, answered separately:
 1. Recordings and readings: is every screen of every recorded amud in the text read from it?
    (results/artscroll-screens.json, made by scripts/artscroll-screens.py: share of each screen's 5-word sequences
    found in the reading; under 0.2 the screen was not read, 0.2-0.35 it was read poorly.) The same file says which
    screens were captured while the page was turning (left edge cut off): those are the only recording problems,
    and that part of the amud must be recorded again.
 2. Cards: for each Lexique word, did the ArtScroll verification happen, and if not, why?
      ok                  ArtScroll quote and section picture
      no_picture          quote found, but no picture of the section
      NOT_FOUND           the amud is recorded and read, but the word was not found in the reading  <- must be fixed
      recorded_not_read   the amud is recorded but its text has not been read yet
      not_recorded        the amud is not recorded (another tractate); "alt" = another place of the word that is
                          in a recorded and read amud, where ArtScroll could be checked instead
      no_material         the word has no sources yet
A card can be marked as explained in artscroll-explained.json ({"N": "why"}) after it was looked at by eye.

Also: a stretch of the reading found on none of the amud's screens means the per-amud PDF (the pictures) lacks a
screen: make that screen again from the video.

Exit code 1 while any screen is unread, any PDF lacks a screen, or any card is NOT_FOUND without an explanation:
do not publish.

Run: python3 scripts/artscroll-check.py   (PRIVATE_DIR=../guemara-private, RECORDED=the per-amud PDF names,
written by scripts/artscroll-screens.py into screens.json)
"""
import json
import os
import sys

PRIVATE = os.environ.get('PRIVATE_DIR', '../guemara-private')
ART = os.path.join(PRIVATE, 'artscroll')
SCREENS = os.path.join(PRIVATE, 'results', 'artscroll-screens.json')
EXPLAINED = os.path.join(PRIVATE, 'results', 'artscroll-explained.json')
RECORDED = os.path.join(PRIVATE, 'results', 'artscroll-recorded.json')  # {"Berakhot": ["2a", ...], "Beitzah": [...]}
REPORT = os.path.join(PRIVATE, 'results', 'artscroll-check.json')
UNREAD = 0.2
WEAK = 0.35


def amud(ref):
    t, rest = ref.rsplit(' ', 1)
    return t, rest.split(':')[0]


def main():
    lex = json.load(open('public/data/lexicon.json'))['words']
    mats = json.load(open(os.path.join(PRIVATE, 'results', 'lexicon-materials.json')))
    crops = json.load(open('public/data/crops/artscroll.json'))
    explained = json.load(open(EXPLAINED)) if os.path.exists(EXPLAINED) else {}
    recorded = json.load(open(RECORDED)) if os.path.exists(RECORDED) else {}
    screens = json.load(open(SCREENS)) if os.path.exists(SCREENS) else {}
    gf = os.path.join(PRIVATE, 'results', 'artscroll-not-on-screens.json')
    # (a chapter introduction at the start of the reading is not a Gemara screen: the PDFs leave it out on purpose)
    def intro(k):
        t, d = k.split(' ')
        f = os.path.join(ART, t, f'{d}.json')
        return os.path.exists(f) and 'introduction' in json.load(open(f))['readA'][:400].lower()
    gaps = {k: [g for g in v if not (g['at'] <= 0.3 and intro(k))]
            for k, v in (json.load(open(gf)) if os.path.exists(gf) else {}).items()}
    gaps = {k: v for k, v in gaps.items() if v}

    def is_read(t, d):
        return os.path.exists(os.path.join(ART, t, f'{d}.json'))

    def is_recorded(t, d):
        return d in recorded.get(t, []) or is_read(t, d)

    # 1. screens
    unread, weak, swipe = [], [], []
    for k, rs in sorted(screens.items()):
        for r in rs:
            if r.get('swipe'):
                swipe.append(f"{k} screen {r['screen']}")
            elif r['n'] >= 50 and r['near'] < UNREAD:
                unread.append(f"{k} screen {r['screen']} ({r['near']:.0%} of its text in the reading)")
            elif r['n'] >= 50 and r['near'] < WEAK:
                weak.append(f"{k} screen {r['screen']} ({r['near']:.0%})")
    # 2. cards
    cards = {}
    for n in sorted(lex, key=int):
        m = mats.get(n)
        if not m:
            cards[n] = {'status': 'no_material'}
            continue
        mp = m['main_passage']
        t, d = amud(mp['ref'])
        rec = {'ref': mp['ref']}
        if mp.get('artscroll'):
            rec['status'] = 'ok' if n in crops else 'no_picture'
        elif is_read(t, d):
            rec['status'] = 'NOT_FOUND'
        elif is_recorded(t, d):
            rec['status'] = 'recorded_not_read'
        else:
            rec['status'] = 'not_recorded'
            pf = os.path.join('public', 'data', 'lexicon-places', f'{n}.json')
            refs = [p['ref'] for g in json.load(open(pf))['groups'] for p in g['places']] if os.path.exists(pf) else []
            refs += [c['ref'] for c in lex[n].get('contexts', [])]
            alt = [r for r in refs if is_read(*amud(r))]
            alt_rec = [r for r in refs if is_recorded(*amud(r))]
            if alt:
                rec['alt'] = alt[0]
            elif alt_rec:
                rec['alt_recorded_not_read'] = alt_rec[0]
        if n in explained:
            rec['explained'] = explained[n]
        cards[n] = rec
    count = {}
    for r in cards.values():
        count[r['status']] = count.get(r['status'], 0) + 1
    fails = [n for n, r in cards.items() if r['status'] == 'NOT_FOUND' and 'explained' not in r]
    report = {'pdf_missing_screens': gaps, 'screens_unread': unread, 'screens_weak': weak, 'recording_swipe': swipe, 'cards': cards, 'count': count, 'fails': fails}
    json.dump(report, open(REPORT, 'w'), ensure_ascii=False, indent=1)
    print(f'{len(lex)} Lexique words: ' + ', '.join(f'{k} {v}' for k, v in sorted(count.items())))
    nr = [r for r in cards.values() if r['status'] == 'not_recorded']
    print(f"  not recorded: {sum('alt' in r for r in nr)} can be checked at another place already read, "
          f"{sum('alt_recorded_not_read' in r for r in nr)} at a place recorded but not read yet, "
          f"{sum('alt' not in r and 'alt_recorded_not_read' not in r for r in nr)} need another tractate")
    print(f'{sum(len(v) for v in screens.values())} screens of {len(screens)} amudim checked')
    if swipe:
        print(f'RECORDING: screens captured while the page was turning, left edge cut off ({len(swipe)}): ' + ', '.join(swipe))
    if gaps:
        print(f'PICTURES: the per-amud PDF lacks a screen that the reading had ({len(gaps)} amudim): '
              + '; '.join(f"{k} ({sum(g['words'] for g in v)} words, from: {v[0]['text'][:50]}…)" for k, v in sorted(gaps.items())))
    if weak:
        print(f'weak readings, look at them ({len(weak)}): ' + ', '.join(weak))
    if unread:
        print(f'SCREENS NOT READ ({len(unread)}):'); [print('  ' + u) for u in unread]
    if fails:
        print(f'WORDS NOT FOUND IN A READ AMUD ({len(fails)}): ' + ', '.join(f'N°{n} {cards[n]["ref"]}' for n in fails))
    if unread or fails or gaps:
        print('-> fix these before publishing'); sys.exit(1)
    print('OK: every screen read, every recorded card verified or explained')


if __name__ == '__main__':
    main()
