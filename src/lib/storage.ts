import AsyncStorage from '@react-native-async-storage/async-storage';

export async function getJSON<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw == null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

/** Enregistre ; si la mémoire est pleine, vide le cache Sefaria et réessaie (le cache n'est jamais bloquant). */
export async function setJSON(key: string, value: unknown): Promise<void> {
  const raw = JSON.stringify(value);
  try {
    await AsyncStorage.setItem(key, raw);
  } catch {
    if (key.startsWith('prep:')) return; // une liste préparée ne prend jamais la place d'autre chose
    try {
      const keys = (await AsyncStorage.getAllKeys()).filter((k) => /^(http:|prep:)/.test(k) && k !== key); // les listes préparées aussi : elles se relisent, une réponse non
      await AsyncStorage.multiRemove(keys);
      await AsyncStorage.setItem(key, raw);
    } catch {
      // mémoire toujours pleine : on continue sans cache
    }
  }
}

/** Efface le cache Sefaria / traductions (pas les profils ni le progrès). */
export async function clearCache(): Promise<number> {
  const keys = await AsyncStorage.getAllKeys();
  const cacheKeys = keys.filter((k) => /^(http:|ref:|entry:|tr:|ai:|pagewords:|prep:)/.test(k));
  await AsyncStorage.multiRemove(cacheKeys);
  return cacheKeys.length;
}

export function todayISO(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return todayISO(new Date(y, m - 1, d + days));
}
