// Traités du Talmud Bavli : nom Sefaria, nom français, première et dernière page.
export type Tractate = { sefaria: string; fr: string; first: string; last: string };

export const TRACTATES: Tractate[] = [
  { sefaria: 'Berakhot', fr: 'Berakhot', first: '2a', last: '64a' },
  { sefaria: 'Shabbat', fr: 'Chabbat', first: '2a', last: '157b' },
  { sefaria: 'Eruvin', fr: 'Erouvin', first: '2a', last: '105a' },
  { sefaria: 'Pesachim', fr: 'Pessa’him', first: '2a', last: '121b' },
  { sefaria: 'Rosh Hashanah', fr: 'Roch Hachana', first: '2a', last: '35a' },
  { sefaria: 'Yoma', fr: 'Yoma', first: '2a', last: '88a' },
  { sefaria: 'Sukkah', fr: 'Soukka', first: '2a', last: '56b' },
  { sefaria: 'Beitzah', fr: 'Beitza', first: '2a', last: '40b' },
  { sefaria: 'Taanit', fr: 'Taanit', first: '2a', last: '31a' },
  { sefaria: 'Megillah', fr: 'Méguila', first: '2a', last: '32a' },
  { sefaria: 'Moed Katan', fr: 'Moëd Katan', first: '2a', last: '29a' },
  { sefaria: 'Chagigah', fr: '’Haguiga', first: '2a', last: '27a' },
  { sefaria: 'Yevamot', fr: 'Yevamot', first: '2a', last: '122b' },
  { sefaria: 'Ketubot', fr: 'Ketoubot', first: '2a', last: '112b' },
  { sefaria: 'Nedarim', fr: 'Nedarim', first: '2a', last: '91b' },
  { sefaria: 'Nazir', fr: 'Nazir', first: '2a', last: '66b' },
  { sefaria: 'Sotah', fr: 'Sota', first: '2a', last: '49b' },
  { sefaria: 'Gittin', fr: 'Guittin', first: '2a', last: '90b' },
  { sefaria: 'Kiddushin', fr: 'Kiddouchin', first: '2a', last: '82b' },
  { sefaria: 'Bava Kamma', fr: 'Baba Kama', first: '2a', last: '119b' },
  { sefaria: 'Bava Metzia', fr: 'Baba Metsia', first: '2a', last: '119a' },
  { sefaria: 'Bava Batra', fr: 'Baba Batra', first: '2a', last: '176b' },
  { sefaria: 'Sanhedrin', fr: 'Sanhédrin', first: '2a', last: '113b' },
  { sefaria: 'Makkot', fr: 'Makot', first: '2a', last: '24b' },
  { sefaria: 'Shevuot', fr: 'Chevouot', first: '2a', last: '49b' },
  { sefaria: 'Avodah Zarah', fr: 'Avoda Zara', first: '2a', last: '76b' },
  { sefaria: 'Horayot', fr: 'Horayot', first: '2a', last: '14a' },
  { sefaria: 'Zevachim', fr: 'Zeva’him', first: '2a', last: '120b' },
  { sefaria: 'Menachot', fr: 'Mena’hot', first: '2a', last: '110a' },
  { sefaria: 'Chullin', fr: '’Houlin', first: '2a', last: '142a' },
  { sefaria: 'Bekhorot', fr: 'Bekhorot', first: '2a', last: '61a' },
  { sefaria: 'Arakhin', fr: 'Arakhin', first: '2a', last: '34a' },
  { sefaria: 'Temurah', fr: 'Temoura', first: '2a', last: '34a' },
  { sefaria: 'Keritot', fr: 'Keritot', first: '2a', last: '28b' },
  { sefaria: 'Meilah', fr: 'Meïla', first: '2a', last: '22a' },
  { sefaria: 'Tamid', fr: 'Tamid', first: '25b', last: '33b' },
  { sefaria: 'Niddah', fr: 'Nida', first: '2a', last: '73a' },
];

export const DEFAULT_PAGE = { tractate: 'Beitzah', daf: '14a' };

export function tractateByName(name: string) {
  return TRACTATES.find((t) => t.sefaria === name);
}

export function frName(name: string) {
  return tractateByName(name)?.fr ?? name;
}

/** Toutes les pages (« 2a », « 2b », …) d'un traité. */
export function pagesOf(t: Tractate): string[] {
  const parse = (d: string) => ({ n: parseInt(d, 10), side: d.endsWith('b') ? 1 : 0 });
  const a = parse(t.first);
  const b = parse(t.last);
  const out: string[] = [];
  for (let n = a.n; n <= b.n; n++) {
    for (const side of [0, 1]) {
      if (n === a.n && side < a.side) continue;
      if (n === b.n && side > b.side) continue;
      out.push(`${n}${side ? 'b' : 'a'}`);
    }
  }
  return out;
}

const NAMES = TRACTATES.map((t) => t.sefaria.replace(/ /g, '\\s')).join('|');
/** Une référence de segment du Bavli, ex. « Gittin 43a:17 ». */
export const BAVLI_SEGMENT_RE = new RegExp(`^(${NAMES}) (\\d+[ab]):(\\d+)$`);
