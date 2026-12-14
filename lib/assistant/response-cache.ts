interface CacheEntry {
  text: string;
  source: "report" | "model";
  createdAt: number;
}

const MAX_CACHE_ENTRIES = 50;

export class AssistantResponseCache {
  private entries = new Map<string, CacheEntry>();

  buildKey(params: {
    repository: string;
    analyzedAt: string;
    period: number;
    normalizedQuestion: string;
  }): string {
    return `${params.repository.toLowerCase()}::${params.analyzedAt}::${params.period}w::${params.normalizedQuestion}`;
  }

  get(key: string): CacheEntry | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    // Refresh insertion order for LRU behavior
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit;
  }

  set(key: string, text: string, source: "report" | "model"): void {
    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) this.entries.delete(oldestKey);
    }
    this.entries.set(key, { text, source, createdAt: Date.now() });
  }

  clear(): void {
    this.entries.clear();
  }
}

export const assistantResponseCache = new AssistantResponseCache();
