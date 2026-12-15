import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAnalysis } from "@/lib/cache/analysis";
import { clearMemoryCache, getMemoryCacheSize, getOrSet } from "@/lib/cache/memory";
import { getRepositoryArchitecture } from "@/lib/github/architecture";
import { getRequestTokenScope, withGitHubToken } from "@/lib/github/client";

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

  it("rejects internal repositories and missing visibility metadata across analysis and architecture", async () => {
    const baseRepo = {
      id: 101,
      name: "internal-repo",
      full_name: "org/internal-repo",
      html_url: "https://github.com/org/internal-repo",
      description: null,
      stargazers_count: 5,
      forks_count: 1,
      watchers_count: 5,
      open_issues_count: 0,
      language: "TypeScript",
      license: null,
      created_at: "2024-01-01T00:00:00Z",
      updated_at: "2024-01-01T00:00:00Z",
      default_branch: "main",
      owner: { login: "org", avatar_url: "https://example.com/a.png", html_url: "https://github.com/org" },
    };

    // Internal visibility (even when private is false)
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ ...baseRepo, private: false, visibility: "internal" }), {
          status: 200,
        }),
      ),
    );
    await expect(
      withGitHubToken("ghp_user_token", () => getAnalysis("org/internal-repo")),
    ).rejects.toMatchObject({ status: 403, kind: "forbidden" });
    await expect(getRepositoryArchitecture("org/internal-repo")).rejects.toMatchObject({
      status: 403,
      kind: "forbidden",
    });
    expect(getMemoryCacheSize()).toBe(0);

    // Missing visibility / private fields
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(baseRepo), { status: 200 })),
    );
    await expect(getAnalysis("org/internal-repo")).rejects.toMatchObject({
      status: 403,
      kind: "forbidden",
    });
    expect(getMemoryCacheSize()).toBe(0);
  });

  it("isolates authenticated analysis caches across users and from anonymous public cache", async () => {
    const publicRepo = {
      id: 202,
      name: "public-app",
      full_name: "org/public-app",
      html_url: "https://github.com/org/public-app",
      description: null,
      private: false,
      visibility: "public",
      stargazers_count: 100,
      forks_count: 10,
      watchers_count: 100,
      open_issues_count: 0,
      language: "TypeScript",
      license: null,
      created_at: "2024-01-01T00:00:00Z",
      updated_at: "2024-01-01T00:00:00Z",
      default_branch: "main",
      owner: { login: "org", avatar_url: "https://example.com/a.png", html_url: "https://github.com/org" },
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = new URL(String(input));
        if (url.pathname === "/repos/org/public-app") {
          return new Response(JSON.stringify(publicRepo), { status: 200 });
        }
        if (url.pathname.endsWith("/stats/participation")) {
          return new Response(JSON.stringify({ owner: [1], all: [2] }), { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }),
    );

    const userAScope = withGitHubToken("ghp_user_a_secret", () => Promise.resolve(getRequestTokenScope()));
    const userBScope = withGitHubToken("ghp_user_b_secret", () => Promise.resolve(getRequestTokenScope()));
    expect(await userAScope).toMatch(/^auth:[a-f0-9]{16}$/);
    expect(await userAScope).not.toContain("ghp_user_a_secret");
    expect(await userAScope).not.toBe(await userBScope);
    expect(getRequestTokenScope()).toBe("public");

    // User A request is fresh and does NOT populate anonymous public cache
    const resA1 = await withGitHubToken("ghp_user_a_secret", () => getAnalysis("org/public-app"));
    expect(resA1.cache.source).toBe("fresh");

    const anonRes = await getAnalysis("org/public-app");
    expect(anonRes.cache.source).toBe("fresh");

    // User B request is also fresh (isolated from User A and anonymous)
    const resB1 = await withGitHubToken("ghp_user_b_secret", () => getAnalysis("org/public-app"));
    expect(resB1.cache.source).toBe("fresh");

    // Repeat User A request hits User A's own isolated cache
    const resA2 = await withGitHubToken("ghp_user_a_secret", () => getAnalysis("org/public-app"));
    expect(resA2.cache.source).toBe("memory");

    // forceRefresh bypasses cached analysis and returns fresh data
    const resA3 = await withGitHubToken("ghp_user_a_secret", () =>
      getAnalysis("org/public-app", { forceRefresh: true }),
    );
    expect(resA3.cache.source).toBe("fresh");
  });

  it("skips /issues/{n}/comments requests when issue.comments === 0", async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(typeof input === "string" ? input : input.toString());
        requestedUrls.push(url.pathname);
        if (url.pathname.endsWith("/repos/org/zero-comments")) {
          return new Response(
            JSON.stringify({
              id: 2,
              name: "zero-comments",
              full_name: "org/zero-comments",
              html_url: "https://github.com/org/zero-comments",
              description: "Zero comment issues test",
              stargazers_count: 10,
              forks_count: 2,
              watchers_count: 10,
              subscribers_count: 3,
              open_issues_count: 2,
              language: "TypeScript",
              license: { name: "MIT", spdx_id: "MIT" },
              created_at: "2024-01-01T00:00:00Z",
              pushed_at: "2026-12-01T00:00:00Z",
              default_branch: "main",
              private: false,
              visibility: "public",
              owner: { login: "org", avatar_url: "https://avatars.githubusercontent.com/u/1?v=4" },
            }),
            { status: 200 },
          );
        }
        if (url.pathname.endsWith("/issues")) {
          return new Response(
            JSON.stringify([
              {
                number: 1,
                state: "open",
                created_at: "2026-11-01T00:00:00Z",
                closed_at: null,
                comments: 0,
                user: { login: "alice" },
              },
              {
                number: 2,
                state: "open",
                created_at: "2026-11-02T00:00:00Z",
                closed_at: null,
                comments: 0,
                user: { login: "bob" },
              },
            ]),
            { status: 200 },
          );
        }
        if (url.pathname.endsWith("/stats/participation")) {
          return new Response(JSON.stringify({ owner: [1], all: [2] }), { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }),
    );

    const result = await getAnalysis("org/zero-comments");
    expect(result.issues.sampled).toBe(2);
    expect(result.issues.unanswered).toBe(2);
    expect(requestedUrls.some((p) => p.includes("/comments"))).toBe(false);
  });
});
