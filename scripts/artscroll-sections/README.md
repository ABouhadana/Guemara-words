# ArtScroll sections (2026-12-13)

Builds `public/data/crops/artscroll/<card>.jpg` (the section the word is in, from its heading bar to the next one,
joined across two screens when it runs over, quoted words in yellow), the whole screens in `crops/artscroll/pages/`
and `public/data/crops/artscroll.json` (`{card: {file, w, h, pages: [{file, w, h}], marks: [[page, x, y, w, h]]}}`).

`sect.py` is the toolkit (finds the card's crop on the amud's recording pages, heading bars, highlight, joins);
`build_art.py` runs it for every card. They were run from a working folder holding the per-amud PDFs from Drive
(`Gemara ArtScroll`), `index.csv` and the old crops (`allcrops/`); paths inside point to that folder.
