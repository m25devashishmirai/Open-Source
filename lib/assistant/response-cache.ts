export type CacheOriginalSource = "gemini" | "browser-model" | "report";

interface CacheEntry {
  text: string;
  source: "report" | "model";
  originalSource: CacheOriginalSource;
  createdAt: number;
}

const MAX_CACHE_ENTRIES = 50;
const CACHE_TTL_MS = 15 * 60 * 1000;

export class AssistantResponseCache {
  private entries = new Map<string, CacheEntry>();

  buildKey(params: {
    repository: string;
    analyzedAt: string;
    period: number;
    normalizedQuestion: string;
    authScope?: string;
    comparisonFingerprint?: string;
  }): string {
    return [
      params.authScope ?? "public",
      params.repository.toLowerCase(),
      params.analyzedAt,
      `${params.period}w`,
      params.comparisonFingerprint ?? "",
      params.normalizedQuestion,
    ].join("::");
  }

  get(key: string): CacheEntry | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (Date.now() - hit.createdAt > CACHE_TTL_MS) {
      this.entries.delete(key);
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit;
  }

  set(
    key: string,
    text: string,
    source: "report" | "model",
    originalSource: CacheOriginalSource = source === "report" ? "report" : "gemini",
  ): void {
    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) this.entries.delete(oldestKey);
    }
    this.entries.set(key, { text, source, originalSource, createdAt: Date.now() });
  }

  clear(): void {
    this.entries.clear();
  }
}

export const assistantResponseCache = new AssistantResponseCache();
