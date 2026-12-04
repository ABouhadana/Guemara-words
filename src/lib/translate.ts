// Traduction automatique standard (DeepL ou Google) de l'anglais de Sefaria vers le français.
import { getJSON, setJSON } from './storage';
import { loadSettings } from './settings';

import { Platform } from 'react-native';

async function deepl(texts: string[], key: string): Promise<string[]> {
  if (Platform.OS === 'web') throw new Error('DeepL ne fonctionne pas dans un navigateur : choisissez Google dans Réglages.');
  const host = key.trim().endsWith(':fx') ? 'api-free.deepl.com' : 'api.deepl.com';
  const res = await fetch(`https://${host}/v2/translate`, {
    method: 'POST',
    headers: { Authorization: `DeepL-Auth-Key ${key.trim()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: texts, source_lang: 'EN', target_lang: 'FR' }),
  });
  if (!res.ok) throw new Error(`DeepL ${res.status} : vérifiez la clé dans Réglages`);
  const data = (await res.json()) as { translations: { text: string }[] };
  return data.translations.map((t) => t.text);
}

async function google(texts: string[], key: string): Promise<string[]> {
  const res = await fetch(
    `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(key.trim())}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: texts, source: 'en', target: 'fr', format: 'text' }),
    },
  );
  if (!res.ok) throw new Error(`Google Translate ${res.status} : vérifiez la clé dans Réglages`);
  const data = (await res.json()) as { data: { translations: { translatedText: string }[] } };
  return data.data.translations.map((t) => t.translatedText);
}

/** Traduit plusieurs textes anglais ; chaque traduction est gardée en cache. */
export async function translateMany(texts: string[]): Promise<string[]> {
  const s = await loadSettings();
  const out: (string | null)[] = [];
  const missing: string[] = [];
  for (const t of texts) {
    const hit = await getJSON<string>(`tr:${s.translator}:${t}`);
    out.push(hit);
    if (hit == null && !missing.includes(t)) missing.push(t);
  }
  if (missing.length) {
    const tr = s.translator === 'deepl' ? await deepl(missing, s.deeplKey) : await google(missing, s.googleKey);
    for (let i = 0; i < missing.length; i++) await setJSON(`tr:${s.translator}:${missing[i]}`, tr[i]);
    for (let i = 0; i < texts.length; i++) {
      if (out[i] == null) out[i] = tr[missing.indexOf(texts[i])];
    }
  }
  return out as string[];
}
