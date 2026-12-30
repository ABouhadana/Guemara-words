// The reviewer's private data: it lives in the PRIVATE repository, is read with the reviewer's key only, and is never part
// of the public app. The reviewer's answers are saved there too (owner, 2026-12-29).
// Preview copy (EXPO_PUBLIC_PREVIEW=1): the same files stand beside the page; the answers are saved online with the page (previewDb.ts) and in this browser.
import { getJSON, setJSON } from './storage';
import { editorToken } from './corrections';
import { PREVIEW, reviewerName } from './settings';
import { isAnswers, readOnline, updateOnline } from './previewDb';

const API = 'https://api.github.com/repos/ABouhadana/Guemara-private/contents/review-app';

const headers = (token: string) => ({ Authorization: `Bearer ${token.trim()}` });
const toB64 = (s: string) => {
  let b = '';
  for (const x of new TextEncoder().encode(s)) b += String.fromCharCode(x);
  return btoa(b);
};

async function call(url: string, init?: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

async function key(): Promise<string> {
  const t = await editorToken();
  if (!t) throw new Error('The reviewer’s key is not on this device (Settings → Editor mode).');
  return t;
}

const packs: Record<string, Promise<Record<string, unknown>>> = {};
/** Reads one private file; null if it does not exist yet. */
export async function readPrivate<T>(file: string): Promise<T | null> {
  if (PREVIEW) {
    if (isAnswers(file)) return readOnline<T>(file).catch(() => getJSON<T>(`preview:${file}`)); // not reached: what this device has; the page says so
    const m = file.match(/^cards\/(.*?(\d))(-places)?\.json$/);
    if (m) { // the test copy has the cards in a few packs (scripts/design/preview_app.sh)
      const pack = m[3] ? `places-${m[2]}` : 'cards-all';
      packs[pack] ??= call(`private/${pack}.json`).then((x) => x.json()).catch((e) => { delete packs[pack]; throw e; });
      return ((await packs[pack])[m[1]] as T) ?? null;
    }
    const r = await call(`private/${file}`);
    return r.ok ? ((await r.json()) as T) : null;
  }
  const r = await call(`${API}/${file}?t=${Date.now()}`, { headers: { ...headers(await key()), Accept: 'application/vnd.github.raw+json' }, cache: 'no-store' });
  // GitHub answers 404 both for a missing file and for a key that cannot see the private repository
  if (r.status === 404) {
    const repo = await call(API.replace('/contents/review-app', ''), { headers: headers(await key()) });
    if (repo.ok) return null;
    throw new Error('This key cannot open the private repository. Please tell Alexandre.');
  }
  if (!r.ok) throw new Error(`GitHub ${r.status} while reading ${file}`);
  return (await r.json()) as T;
}

/** Changes one private file: it is read again just before writing, so two devices never erase each other's answers. */
export async function updatePrivate<T>(file: string, change: (old: T | null) => T, message: string): Promise<T> {
  if (PREVIEW) {
    const next = await updateOnline<T>(file, change);
    await setJSON(`preview:${file}`, next);
    return next;
  }
  const token = await key();
  for (let attempt = 1; ; attempt++) {
    const get = await call(`${API}/${file}?t=${Date.now()}`, { headers: { ...headers(token), Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (!get.ok && get.status !== 404) throw new Error(`GitHub ${get.status} while reading ${file}`);
    const now = get.ok ? ((await get.json()) as { sha: string; content: string }) : null;
    let old: T | null = null;
    if (now?.content) old = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(now.content.replace(/\s/g, '')), (c) => c.charCodeAt(0)))) as T;
    else if (now) { // above 1 MB GitHub sends the text only this way
      old = await readPrivate<T>(file);
      if (!old) throw new Error(`${file} could not be read again before saving`);
    }
    const next = change(old);
    if (old && JSON.stringify(old) === JSON.stringify(next)) return old;
    const put = await call(`${API}/${file}`, {
      method: 'PUT',
      headers: { ...headers(token), Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, content: toB64(JSON.stringify(next, null, 1)), ...(now ? { sha: now.sha } : {}), branch: 'main' }),
    });
    if (put.ok) return next;
    if ((put.status === 409 || put.status === 422) && attempt < 4) continue; // someone saved in between: read again
    throw new Error(`GitHub ${put.status} while saving ${file}`);
  }
}

/** Only the Rav confirms (owner, 2026-12-29): what another profile does on the review screens goes to a test file of its own. */
export async function answersFile(file: string): Promise<string> {
  if (PREVIEW) return file;
  const name = await reviewerName().catch(() => '');
  return /jessurun/i.test(name) ? file : `test-${file}`;
}
