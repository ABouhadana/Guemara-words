// Porter stemmer (M. F. Porter, 1980): "permit", "permitted", "permitting" → "permit". Used by the statistical aligner
// when ALIGNER_STEM is on (owner, 18 Dec 2026: English word forms count as one word), after testing.
const isCons = (w: string, i: number): boolean => {
  const c = w[i];
  if ('aeiou'.includes(c)) return false;
  if (c === 'y') return i === 0 ? true : !isCons(w, i - 1);
  return true;
};
const m = (s: string): number => {
  let n = 0, i = 0;
  const L = s.length;
  while (i < L && isCons(s, i)) i++;
  while (i < L) {
    while (i < L && !isCons(s, i)) i++;
    if (i >= L) break;
    while (i < L && isCons(s, i)) i++;
    n++;
  }
  return n;
};
const hasVowel = (s: string) => [...s].some((_, i) => !isCons(s, i));
const dbl = (s: string) => s.length > 1 && s[s.length - 1] === s[s.length - 2] && isCons(s, s.length - 1);
const cvc = (s: string) => {
  const L = s.length;
  return L >= 3 && isCons(s, L - 3) && !isCons(s, L - 2) && isCons(s, L - 1) && !'wxy'.includes(s[L - 1]);
};
const rep = (w: string, list: [string, string][], cond: (stem: string) => boolean): string => {
  for (const [a, b] of list) if (w.endsWith(a)) { const st = w.slice(0, -a.length); return cond(st) ? st + b : w; }
  return w;
};
const cache = new Map<string, string>();
export function stem(word: string): string {
  if (word.length <= 2) return word;
  const hit = cache.get(word);
  if (hit) return hit;
  let w = word;
  // 1a
  if (w.endsWith('sses')) w = w.slice(0, -2);
  else if (w.endsWith('ies')) w = w.slice(0, -2);
  else if (w.endsWith('ss')) {}
  else if (w.endsWith('s')) w = w.slice(0, -1);
  // 1b
  let extra = false;
  if (w.endsWith('eed')) { if (m(w.slice(0, -3)) > 0) w = w.slice(0, -1); }
  else if (w.endsWith('ed') && hasVowel(w.slice(0, -2))) { w = w.slice(0, -2); extra = true; }
  else if (w.endsWith('ing') && hasVowel(w.slice(0, -3))) { w = w.slice(0, -3); extra = true; }
  if (extra) {
    if (w.endsWith('at') || w.endsWith('bl') || w.endsWith('iz')) w += 'e';
    else if (dbl(w) && !'lsz'.includes(w[w.length - 1])) w = w.slice(0, -1);
    else if (m(w) === 1 && cvc(w)) w += 'e';
  }
  // 1c
  if (w.endsWith('y') && hasVowel(w.slice(0, -1))) w = w.slice(0, -1) + 'i';
  // 2
  w = rep(w, [['ational', 'ate'], ['tional', 'tion'], ['enci', 'ence'], ['anci', 'ance'], ['izer', 'ize'], ['abli', 'able'], ['alli', 'al'], ['entli', 'ent'], ['eli', 'e'], ['ousli', 'ous'], ['ization', 'ize'], ['ation', 'ate'], ['ator', 'ate'], ['alism', 'al'], ['iveness', 'ive'], ['fulness', 'ful'], ['ousness', 'ous'], ['aliti', 'al'], ['iviti', 'ive'], ['biliti', 'ble']].sort((a, b) => b[0].length - a[0].length) as [string, string][], (s) => m(s) > 0);
  // 3
  w = rep(w, [['icate', 'ic'], ['ative', ''], ['alize', 'al'], ['iciti', 'ic'], ['ical', 'ic'], ['ful', ''], ['ness', '']], (s) => m(s) > 0);
  // 4
  const s4 = ['ement', 'ance', 'ence', 'able', 'ible', 'ment', 'ant', 'ent', 'ism', 'ate', 'iti', 'ous', 'ive', 'ize', 'ion', 'al', 'er', 'ic', 'ou'];
  for (const suf of s4)
    if (w.endsWith(suf)) {
      const st = w.slice(0, -suf.length);
      if (m(st) > 1 && (suf !== 'ion' || /[st]$/.test(st))) w = st;
      break;
    }
  // 5
  if (w.endsWith('e')) { const st = w.slice(0, -1); if (m(st) > 1 || (m(st) === 1 && !cvc(st))) w = st; }
  if (m(w) > 1 && dbl(w) && w.endsWith('l')) w = w.slice(0, -1);
  cache.set(word, w);
  return w;
}
