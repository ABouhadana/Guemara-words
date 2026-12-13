import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const WEB = Platform.OS === 'web';
const store = {
  get: async (k: string) => (WEB ? globalThis.localStorage?.getItem(k) ?? null : SecureStore.getItemAsync(k)),
  set: async (k: string, v: string) => (WEB ? globalThis.localStorage?.setItem(k, v) : SecureStore.setItemAsync(k, v)),
};

// Clés API : saisies dans Réglages, stockées sur l'appareil (trousseau sécurisé sur téléphone, stockage du navigateur sur le web).
export type Settings = {
  claudeKey: string;
  claudeModel: string;
  translator: 'deepl' | 'google';
  deeplKey: string;
  googleKey: string;
  githubToken?: string; // editor mode: a GitHub token with write access to the repository (expert reviews)
  reviewerName?: string; // editor mode: who reviews on this device (saved with each review and in its commit message)
};

export const DEFAULT_SETTINGS: Settings = {
  claudeKey: '',
  claudeModel: 'claude-sonnet-5-5',
  translator: Platform.OS === 'web' ? 'google' : 'deepl',
  deeplKey: '',
  googleKey: '',
};

const KEY = 'gemara_settings_v1';
let cached: Settings | null = null;

export async function loadSettings(): Promise<Settings> {
  if (cached) return cached;
  try {
    const raw = await store.get(KEY);
    cached = raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
  } catch {
    cached = { ...DEFAULT_SETTINGS };
  }
  return cached!;
}

export async function saveSettings(s: Settings): Promise<void> {
  cached = s;
  await store.set(KEY, JSON.stringify(s));
}

export function translatorReady(s: Settings): boolean {
  return s.translator === 'deepl' ? !!s.deeplKey.trim() : !!s.googleKey.trim();
}

/** The reviewer name of this device. Every review must carry one, so saving without it stops with this message. */
export async function reviewerName(): Promise<string> {
  const name = (await loadSettings()).reviewerName?.trim();
  if (!name) throw new Error('Enter your reviewer name in Settings → Editor mode before reviewing.');
  return name;
}
