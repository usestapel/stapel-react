/**
 * Per-draft `client_key` persistence — what makes `POST posts/` safe to
 * repeat.
 *
 * stapel-posts dedupes a create on `(author, kind, client_key)`: a replayed
 * key answers 200 with the post it already created. The key therefore has
 * to exist BEFORE the first request leaves and survive anything that can
 * make the client send it again — a double click, a retry after a network
 * fault, an offline queue replaying after a reload. It is minted the first
 * time a draft is submitted, written to storage, and forgotten only when a
 * create for that draft has succeeded (or the draft is discarded).
 */

/** The synchronous subset of the Web Storage API the store needs. */
export interface ClientKeyStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /** Enumeration (Web Storage has it) — lets sign-out wipe every draft key. */
  readonly length?: number;
  key?(index: number): string | null;
}

export const CLIENT_KEY_PREFIX = "stapel.posts.client_key:";

/** The backend's `client_key` max length. */
const MAX_KEY = 64;

/** A v4 UUID; `crypto.randomUUID` where the platform has it. */
export function newClientKey(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c !== undefined && typeof c.randomUUID === "function") {
    return c.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (c !== undefined && typeof c.getRandomValues === "function") {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** An in-memory store: survives re-renders and retries, not a reload. */
export function memoryClientKeyStorage(): ClientKeyStorage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (index) => [...map.keys()][index] ?? null,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

let fallback: ClientKeyStorage | null = null;

/**
 * `localStorage` when the platform has a working one (a private mode that
 * throws on write does not count), else one process-wide memory store.
 */
export function defaultClientKeyStorage(): ClientKeyStorage {
  try {
    const ls = (globalThis as { localStorage?: Storage }).localStorage;
    if (ls !== undefined) {
      const probe = `${CLIENT_KEY_PREFIX}__probe`;
      ls.setItem(probe, "1");
      ls.removeItem(probe);
      return ls;
    }
  } catch {
    // fall through to memory
  }
  fallback ??= memoryClientKeyStorage();
  return fallback;
}

function slot(draftId: string): string {
  return `${CLIENT_KEY_PREFIX}${draftId}`;
}

/** The draft's key, minted and persisted on first use. */
export function ensureClientKey(storage: ClientKeyStorage, draftId: string): string {
  let existing: string | null = null;
  try {
    existing = storage.getItem(slot(draftId));
  } catch {
    existing = null;
  }
  if (existing !== null && existing.length > 0 && existing.length <= MAX_KEY) {
    return existing;
  }
  const key = newClientKey();
  try {
    storage.setItem(slot(draftId), key);
  } catch {
    // A store that refuses writes still dedupes within this call chain.
  }
  return key;
}

/** Drop the draft's key — after a successful create, or a discarded draft. */
export function forgetClientKey(storage: ClientKeyStorage, draftId: string): void {
  try {
    storage.removeItem(slot(draftId));
  } catch {
    // nothing to do
  }
}

/** Remove every draft key this pair wrote (sign-out on a shared device). */
export function clearClientKeys(storage: ClientKeyStorage): void {
  if (typeof storage.key !== "function" || typeof storage.length !== "number") return;
  const doomed: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const k = storage.key(i);
    if (k !== null && k.startsWith(CLIENT_KEY_PREFIX)) doomed.push(k);
  }
  for (const k of doomed) {
    try {
      storage.removeItem(k);
    } catch {
      // nothing to do
    }
  }
}
