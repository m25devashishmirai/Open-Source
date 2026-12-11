import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearMemoryCache, getOrSet } from "@/lib/cache/memory";

describe("in-memory cache", () => {
  beforeEach(() => {
    clearMemoryCache();
    vi.useRealTimers();
  });

  it("reuses unexpired values and refreshes expired entries", async () => {
    vi.useFakeTimers();
    const loader = vi.fn().mockResolvedValueOnce("first").mockResolvedValueOnce("second");
    const first = await getOrSet("repo", 1, loader);
    expect(first.hit).toBe(false);
    expect((await getOrSet("repo", 1, loader)).value).toBe("first");
    expect(loader).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1001);
    expect((await getOrSet("repo", 1, loader)).value).toBe("second");
  });

  it("coalesces concurrent cache misses", async () => {
    let finish!: (value: string) => void;
    const loader = vi.fn(() => new Promise<string>((resolve) => { finish = resolve; }));
    const first = getOrSet("shared", 5, loader);
    const second = getOrSet("shared", 5, loader);
    finish("loaded");
    const results = await Promise.all([first, second]);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(results.map((result) => result.value)).toEqual(["loaded", "loaded"]);
  });
});
