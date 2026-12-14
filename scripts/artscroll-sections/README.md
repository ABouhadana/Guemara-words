# ArtScroll sections (2026-12-13)

Builds `public/data/crops/artscroll/<card>.jpg` (the section the word is in, from its heading bar to the next one,
joined across two screens when it runs over, quoted words in yellow), the whole screens in `crops/artscroll/pages/`
and `public/data/crops/artscroll.json` (`{card: {file, w, h, pages: [{file, w, h}], marks: [[page, x, y, w, h]]}}`).

`sect.py` is the toolkit (finds the card's crop on the amud's recording pages, heading bars, highlight, joins);
`build_art.py` runs it for every card. They were run from a working folder holding the per-amud PDFs from Drive
(`Gemara ArtScroll`), `index.csv` and the old crops (`allcrops/`); paths inside point to that folder.

## Before publishing: the ArtScroll check (2026-12-13)

After every new recording or new reading, and before publishing:

1. `PDF_DIR=<per-amud PDFs> PRIVATE_DIR=../guemara-private python3 scripts/artscroll-screens.py`: every screen of every
   recorded amud is read by OCR and compared with the reading (new amudim only; delete a key from
   `results/artscroll-screens.json` to redo one).
2. `PRIVATE_DIR=../guemara-private python3 scripts/artscroll-check.py`: says, separately,
   - recordings: screens captured while the page was turning (left edge cut off): record that part again;
   - readings: screens not read, weak readings, PDFs missing a screen that the reading had;
   - cards: for each of the 500 Lexique words, whether ArtScroll was verified, and if not why
     (word not found in a read amud / amud recorded but not read / amud not recorded).
   It exits with an error while a screen is unread, a PDF lacks a screen, or a card of a read amud is not found
   (unless explained in `results/artscroll-explained.json`). Fix those first.
3. A word the automatic match missed is found by eye on the recording and written to
   `results/artscroll-manual.json` (`scripts/lexicon-sources.ts` uses it); its picture: a row in `index.csv`.
