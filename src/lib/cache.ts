import { get, set, del, keys } from 'idb-keyval';
import { Manifest, OutboxOp, GithubConfig } from '@/types';

const KEY_MANIFEST = 'rv:manifest';
const KEY_MANIFEST_SHA = 'rv:manifestSha';
const KEY_OUTBOX = 'rv:outbox';
const KEY_LAST_SYNC_AT = 'rv:lastSyncAt';
const KEY_BLOB_META = 'rv:blob_meta';
const KEY_CONFIG_VAULT = 'rv:config_vault';
const PREFIX_BLOB = 'rv:blob:';

export const MAX_BLOB_CACHE_BYTES = 150 * 1024 * 1024; // 150 MB

export interface BlobMetaEntry {
  path: string;
  size: number;
  lastAccessedAt: number;
  isThumb: boolean;
}

export type BlobMetaMap = Record<string, BlobMetaEntry>;

export interface SyncCacheSnapshot {
  manifest: Manifest | null;
  manifestSha: string | null;
  outbox: OutboxOp[];
  lastSyncAt: string | null;
}

/**
 * Synchronous zero-latency localStorage snapshot for Frame-1 cold boot before IndexedDB opens.
 */
export function readSyncCacheSnapshot(): SyncCacheSnapshot {
  const empty: SyncCacheSnapshot = {
    manifest: null,
    manifestSha: null,
    outbox: [],
    lastSyncAt: null,
  };
  if (typeof window === 'undefined' || !window.localStorage) {
    return empty;
  }
  try {
    const rawManifest = window.localStorage.getItem(KEY_MANIFEST);
    const manifest = rawManifest ? (JSON.parse(rawManifest) as Manifest) : null;
    const manifestSha = window.localStorage.getItem(KEY_MANIFEST_SHA) || null;
    const rawOutbox = window.localStorage.getItem(KEY_OUTBOX);
    const outbox = rawOutbox ? (JSON.parse(rawOutbox) as OutboxOp[]) : [];
    const lastSyncAt = window.localStorage.getItem(KEY_LAST_SYNC_AT) || null;
    return { manifest, manifestSha, outbox, lastSyncAt };
  } catch {
    return empty;
  }
}

export async function getCachedManifest(): Promise<Manifest | null> {
  const idbManifest = (await get<Manifest>(KEY_MANIFEST)) || null;
  if (idbManifest) return idbManifest;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = localStorage.getItem(KEY_MANIFEST);
      if (raw) return JSON.parse(raw);
    }
  } catch {}
  return null;
}

export async function setCachedManifest(manifest: Manifest): Promise<void> {
  await set(KEY_MANIFEST, manifest);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.setItem(KEY_MANIFEST, JSON.stringify(manifest));
    }
  } catch {}
}

export async function getCachedManifestSha(): Promise<string | null> {
  const idbSha = (await get<string>(KEY_MANIFEST_SHA)) || null;
  if (idbSha) return idbSha;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return localStorage.getItem(KEY_MANIFEST_SHA);
    }
  } catch {}
  return null;
}

export async function setCachedManifestSha(sha: string): Promise<void> {
  await set(KEY_MANIFEST_SHA, sha);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.setItem(KEY_MANIFEST_SHA, sha);
    }
  } catch {}
}

export async function getCachedOutbox(): Promise<OutboxOp[]> {
  const idbOutbox = (await get<OutboxOp[]>(KEY_OUTBOX)) || null;
  if (idbOutbox) return idbOutbox;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = localStorage.getItem(KEY_OUTBOX);
      if (raw) return JSON.parse(raw);
    }
  } catch {}
  return [];
}

export async function setCachedOutbox(outbox: OutboxOp[]): Promise<void> {
  await set(KEY_OUTBOX, outbox);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.setItem(KEY_OUTBOX, JSON.stringify(outbox));
    }
  } catch {}
}

export async function getLastSyncAt(): Promise<string | null> {
  const idbVal = (await get<string>(KEY_LAST_SYNC_AT)) || null;
  if (idbVal) return idbVal;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(KEY_LAST_SYNC_AT);
    }
  } catch {}
  return null;
}

export async function setLastSyncAt(time: string): Promise<void> {
  await set(KEY_LAST_SYNC_AT, time);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(KEY_LAST_SYNC_AT, time);
    }
  } catch {}
}

export async function getCachedConfig(): Promise<GithubConfig | null> {
  return (await get<GithubConfig>(KEY_CONFIG_VAULT)) || null;
}

export async function setCachedConfig(config: GithubConfig): Promise<void> {
  await set(KEY_CONFIG_VAULT, config);
}

export async function clearCachedConfig(): Promise<void> {
  await del(KEY_CONFIG_VAULT);
}

let inMemoryBlobMeta: BlobMetaMap | null = null;
const lastLruTouchMap = new Map<string, number>();
const LRU_TOUCH_INTERVAL_MS = 60_000;

async function getBlobMetaMap(): Promise<BlobMetaMap> {
  if (inMemoryBlobMeta) return inMemoryBlobMeta;
  inMemoryBlobMeta = (await get<BlobMetaMap>(KEY_BLOB_META)) || {};
  return inMemoryBlobMeta;
}

async function setBlobMetaMap(meta: BlobMetaMap): Promise<void> {
  inMemoryBlobMeta = meta;
  await set(KEY_BLOB_META, meta);
}

export async function getCachedBlob(path: string): Promise<Uint8Array | null> {
  const blobKey = `${PREFIX_BLOB}${path}`;
  const data = await get<Uint8Array>(blobKey);
  if (!data) return null;

  // Update LRU timestamp lazily in background (at most once per minute) without blocking caller
  const now = Date.now();
  const lastTouch = lastLruTouchMap.get(path) || 0;
  if (now - lastTouch >= LRU_TOUCH_INTERVAL_MS) {
    lastLruTouchMap.set(path, now);
    getBlobMetaMap()
      .then((meta) => {
        if (meta[path]) {
          meta[path].lastAccessedAt = now;
          return setBlobMetaMap(meta);
        }
      })
      .catch(() => {});
  }

  return data;
}

export async function setCachedBlob(path: string, bytes: Uint8Array): Promise<void> {
  const isThumb = path.startsWith('thumbs/');
  const meta = await getBlobMetaMap();

  // If adding this blob would exceed the 150 MB limit, evict LRU non-thumb blobs
  if (!isThumb) {
    let currentTotalSize = Object.values(meta)
      .filter((m) => !m.isThumb)
      .reduce((sum, item) => sum + item.size, 0);

    const needed = bytes.byteLength;
    if (currentTotalSize + needed > MAX_BLOB_CACHE_BYTES) {
      // Sort evictable entries by lastAccessedAt ascending
      const evictable = Object.values(meta)
        .filter((m) => !m.isThumb)
        .sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);

      for (const entry of evictable) {
        if (currentTotalSize + needed <= MAX_BLOB_CACHE_BYTES) break;
        await del(`${PREFIX_BLOB}${entry.path}`);
        delete meta[entry.path];
        currentTotalSize -= entry.size;
      }
    }
  }

  meta[path] = {
    path,
    size: bytes.byteLength,
    lastAccessedAt: Date.now(),
    isThumb,
  };

  await set(`${PREFIX_BLOB}${path}`, bytes);
  await setBlobMetaMap(meta);
}

export async function deleteCachedBlob(path: string): Promise<void> {
  await del(`${PREFIX_BLOB}${path}`);
  const meta = await getBlobMetaMap();
  if (meta[path]) {
    delete meta[path];
    await setBlobMetaMap(meta);
  }
}

export async function clearAllCache(): Promise<void> {
  inMemoryBlobMeta = null;
  lastLruTouchMap.clear();
  const allKeys = await keys();
  for (const k of allKeys) {
    if (typeof k === 'string' && (k.startsWith('rv:') || k.startsWith(PREFIX_BLOB))) {
      await del(k);
    }
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.removeItem(KEY_MANIFEST);
      localStorage.removeItem(KEY_MANIFEST_SHA);
      localStorage.removeItem(KEY_OUTBOX);
      localStorage.removeItem(KEY_LAST_SYNC_AT);
    }
  } catch {}
}

