interface Entry<T> {
  value: T;
  expiresAt: number;
}

const DEFAULT_MAX_ENTRIES = 120;

const cache = new Map<string, Entry<unknown>>();
const pending = new Map<string, Promise<unknown>>();
let cacheGeneration = 0;

function maxEntries(): number {
  const parsed = Number(process.env.MEMORY_CACHE_MAX_ENTRIES);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : DEFAULT_MAX_ENTRIES;
}

function pruneExpired(now: number): void {
  for (const [k, entry] of cache.entries()) {
    if (entry.expiresAt <= now) {
      cache.delete(k);
    }
  }
}

function setBounded<T>(key: string, value: T, expiresAt: number): void {
  const limit = maxEntries();
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= limit) {
    pruneExpired(Date.now());
    while (cache.size >= limit) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey === undefined) break;
      cache.delete(oldestKey);
    }
  }
  cache.set(key, { value, expiresAt });
}

export async function getOrSet<T>(
  key: string,
  ttlSeconds: number | ((value: T) => number),
  loader: () => Promise<T>,
): Promise<{ value: T; hit: boolean; expiresAt: number }> {
  const now = Date.now();
  const cached = cache.get(key) as Entry<T> | undefined;
  if (cached) {
    if (cached.expiresAt > now) {
      // Refresh LRU order
      cache.delete(key);
      cache.set(key, cached);
      return { value: cached.value, hit: true, expiresAt: cached.expiresAt };
    }
    cache.delete(key);
  }

  const existing = pending.get(key) as Promise<{ value: T; expiresAt: number }> | undefined;
  if (existing) {
    const shared = await existing;
    return { value: shared.value, hit: true, expiresAt: shared.expiresAt };
  }

  const startGen = cacheGeneration;
  const task = (async () => {
    const value = await loader();
    const resolvedTtl = Math.max(1, typeof ttlSeconds === "function" ? ttlSeconds(value) : ttlSeconds);
    const expiresAt = Date.now() + resolvedTtl * 1000;
    // Prevent stale in-flight writes if cache was cleared while loader was running
    if (cacheGeneration === startGen) {
      setBounded(key, value, expiresAt);
    }
    return { value, expiresAt };
  })();

  pending.set(key, task);
  try {
    const result = await task;
    return { value: result.value, hit: false, expiresAt: result.expiresAt };
  } finally {
    if (pending.get(key) === task) {
      pending.delete(key);
    }
  }
}

export function deleteMemoryCacheKey(key: string): void {
  cache.delete(key);
  pending.delete(key);
}

export function clearMemoryCache(): void {
  cacheGeneration += 1;
  cache.clear();
  pending.clear();
}

export function getMemoryCacheSize(): number {
  pruneExpired(Date.now());
  return cache.size;
}
