import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/** The owner's private test copy: private files beside the page, only his answers are saved online, with the page (previewDb.ts). */
export const PREVIEW = process.env.EXPO_PUBLIC_PREVIEW === '1';

/** The students' screens (home, tests, page, progress, search). Off while the Rav goes through the cards (owner, 2026-12-29):
 *  the app then opens on the reviewer's pages. Nothing is deleted; `true` puts everything back. */
export const STUDENTS: boolean = false;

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

/** The profile in use on this device: its name is the reviewer's name, saved with each review and in its commit. */
let activeProfileName: string | null = null;
export const setActiveProfileName = (name: string | null | undefined) => {
  activeProfileName = name?.trim() || null;
};
export async function reviewerName(): Promise<string> {
  if (!activeProfileName) throw new Error('Choose your profile before reviewing: its name is saved with each review.');
  return activeProfileName;
}

/** Only the Rav confirms (owner, 2026-12-29); his name was written in several ways in December. */
export const isRav = (by?: string) => /jessurun|yeshurun/i.test(by ?? '');
