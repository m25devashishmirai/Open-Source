import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAnalysis } from "@/lib/cache/analysis";
import { clearMemoryCache, getMemoryCacheSize, getOrSet } from "@/lib/cache/memory";
import { withGitHubToken } from "@/lib/github/client";

describe("in-memory cache & database-free analysis", () => {
  beforeEach(() => {
    clearMemoryCache();
    vi.useRealTimers();
    delete process.env.MEMORY_CACHE_MAX_ENTRIES;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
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

  it("coalesces concurrent cache misses and cleans up failed loaders", async () => {
    let finish!: (value: string) => void;
    const loader = vi.fn(() => new Promise<string>((resolve) => { finish = resolve; }));
    const first = getOrSet("shared", 5, loader);
    const second = getOrSet("shared", 5, loader);
    finish("loaded");
    const results = await Promise.all([first, second]);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(results.map((result) => result.value)).toEqual(["loaded", "loaded"]);

    const failing = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce("recovered");
    await expect(getOrSet("fail-key", 5, failing)).rejects.toThrow("boom");
    expect((await getOrSet("fail-key", 5, failing)).value).toBe("recovered");
  });

  it("enforces bounded LRU capacity and prevents stale writes after clearMemoryCache", async () => {
    process.env.MEMORY_CACHE_MAX_ENTRIES = "2";
    await getOrSet("k1", 60, async () => "v1");
    await getOrSet("k2", 60, async () => "v2");
    await getOrSet("k3", 60, async () => "v3");
    expect(getMemoryCacheSize()).toBe(2);

    let resolveInflight!: (v: string) => void;
    const inflight = getOrSet("race", 60, () => new Promise<string>((r) => { resolveInflight = r; }));
    clearMemoryCache();
    resolveInflight("stale");
    await inflight;
    expect(getMemoryCacheSize()).toBe(0);
  });

  it("rejects private repositories without caching them even with a session token", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          id: 99,
          name: "secret",
          full_name: "org/secret",
          html_url: "https://github.com/org/secret",
          description: null,
          private: true,
          visibility: "private",
          stargazers_count: 1,
          forks_count: 0,
          watchers_count: 1,
          open_issues_count: 0,
          language: "TypeScript",
          license: null,
          created_at: "2024-01-01T00:00:00Z",
          updated_at: "2024-01-01T00:00:00Z",
          default_branch: "main",
          owner: { login: "org", avatar_url: "https://example.com/a.png", html_url: "https://github.com/org" },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      withGitHubToken("ghp_user_token", () => getAnalysis("org/secret")),
    ).rejects.toMatchObject({ status: 403, kind: "forbidden" });
    expect(getMemoryCacheSize()).toBe(0);
  });
});
