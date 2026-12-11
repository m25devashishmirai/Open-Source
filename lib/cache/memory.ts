interface Entry<T> {
  value: T;
  expiresAt: number;
}

const cache = new Map<string, Entry<unknown>>();
const pending = new Map<string, Promise<unknown>>();

export async function getOrSet<T>(
  key: string,
  ttlSeconds: number,
  loader: () => Promise<T>,
): Promise<{ value: T; hit: boolean; expiresAt: number }> {
  const cached = cache.get(key) as Entry<T> | undefined;
  if (cached && cached.expiresAt > Date.now()) {
    return { value: cached.value, hit: true, expiresAt: cached.expiresAt };
  }
  const existing = pending.get(key) as Promise<T> | undefined;
  if (existing) {
    const value = await existing;
    const entry = cache.get(key) as Entry<T>;
    return { value, hit: true, expiresAt: entry.expiresAt };
  }
  const task = loader();
  pending.set(key, task);
  try {
    const value = await task;
    const expiresAt = Date.now() + ttlSeconds * 1000;
    cache.set(key, { value, expiresAt });
    return { value, hit: false, expiresAt };
  } finally {
    pending.delete(key);
  }
}

export function clearMemoryCache(): void {
  cache.clear();
  pending.clear();
}
