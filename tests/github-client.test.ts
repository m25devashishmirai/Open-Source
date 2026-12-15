import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearGitHubEtagCache,
  githubPaginate,
  githubPaginateOutcome,
  githubRequest,
  githubRequestOutcome,
  GitHubApiError,
  withGitHubToken,
} from "@/lib/github/client";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("GitHub REST client", () => {
  it("paginates until a short page is returned", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify([{ id: 1 }, { id: 2 }]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ id: 3 }]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const rows = await githubPaginate<{ id: number }>("/repos/acme/app/issues", 3, 2);
    expect(rows.map((row) => row.id)).toEqual([1, 2, 3]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toContain("page=2");
  });

  it("handles HTTP 202 followed by 200 and repeated HTTP 202 pending without throwing", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 202 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ week: 1, total: 5, days: [] }]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const outcomePromise = githubPaginateOutcome<{ week: number }>("/repos/acme/app/stats/commit_activity");
    await vi.runAllTimersAsync();
    const outcome = await outcomePromise;
    expect(outcome).toEqual({ kind: "ok", data: [{ week: 1, total: 5, days: [] }] });

    const repeated202 = vi.fn().mockResolvedValue(new Response(JSON.stringify({}), { status: 202 }));
    vi.stubGlobal("fetch", repeated202);
    const pendingPromise = githubPaginateOutcome<{ week: number }>("/repos/acme/app/stats/commit_activity");
    await vi.runAllTimersAsync();
    const pending = await pendingPromise;
    expect(pending).toEqual({ kind: "pending", data: [] });
  });

  it("handles HTTP 204 empty responses cleanly without JSON parse error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    const single = await githubRequestOutcome("/repos/acme/empty/stats/participation");
    expect(single.kind).toBe("empty");

    const paginated = await githubPaginateOutcome("/repos/acme/empty/contributors");
    expect(paginated).toEqual({ kind: "empty", data: [] });
  });

  it("rejects non-array pagination responses and invalid JSON", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ unexpected: true }), { status: 200 })));
    await expect(githubPaginate("/repos/acme/app/issues")).rejects.toMatchObject({
      name: "GitHubApiError",
      status: 502,
    });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("not-json{", { status: 200 })));
    await expect(githubRequest("/repos/acme/app")).rejects.toMatchObject({
      name: "GitHubApiError",
      status: 502,
      kind: "invalid",
    });
  });

  it("retries transient server failures with bounded exponential delay", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = githubRequest<{ ok: boolean }>("/repos/acme/app");
    await vi.advanceTimersByTimeAsync(1000);
    await expect(result).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries GitHub secondary rate limits using Retry-After", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("", { status: 429, headers: { "Retry-After": "1" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = githubRequest<{ ok: boolean }>("/repos/acme/app");
    await vi.advanceTimersByTimeAsync(1000);
    await expect(result).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("differentiates 401, 403 rate limit, 403 permission, 404, 409 empty, and 422", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 401 })));
    await expect(githubRequest("/repos/acme/app")).rejects.toMatchObject({ status: 401, kind: "auth" });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 403, headers: { "x-ratelimit-remaining": "0" } })));
    await expect(githubRequest("/repos/acme/app")).rejects.toMatchObject({ status: 403, kind: "rate_limit" });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 403 })));
    await expect(githubRequest("/repos/acme/app")).rejects.toMatchObject({ status: 403, kind: "forbidden" });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("private response", { status: 404 })));
    await expect(githubRequest("/repos/acme/missing")).rejects.toMatchObject({
      name: "GitHubApiError",
      status: 404,
      message: "Repository not found or it is not publicly accessible.",
    } satisfies Partial<GitHubApiError>);

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 409 })));
    await expect(githubRequest("/repos/acme/empty")).rejects.toMatchObject({ status: 409, kind: "empty" });

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 422 })));
    await expect(githubRequest("/repos/acme/app")).rejects.toMatchObject({ status: 422, kind: "invalid" });
  });

  it("uses request-scoped token inside withGitHubToken without leaking", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await withGitHubToken("ghp_session_test", () => githubRequest("/repos/acme/app"));
    const scopedHeaders = fetchMock.mock.calls[0][1]?.headers as Record<string, string>;
    expect(scopedHeaders.Authorization).toBe("Bearer ghp_session_test");

    await githubRequest("/repos/acme/app");
    const unscopedHeaders = fetchMock.mock.calls[1][1]?.headers as Record<string, string>;
    expect(unscopedHeaders.Authorization).toBeUndefined();
  });

  it("caches ETags per token scope and serves 304 Not Modified without re-downloading", async () => {
    clearGitHubEtagCache();
    let call = 0;
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      call += 1;
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (call === 1) {
        expect(headers["If-None-Match"]).toBeUndefined();
        return new Response(JSON.stringify({ stargazers_count: 42 }), {
          status: 200,
          headers: { ETag: '"v1-etag"' },
        });
      }
      if (call === 2) {
        expect(headers["If-None-Match"]).toBe('"v1-etag"');
        return new Response(null, { status: 304 });
      }
      // Authenticated scope must NOT reuse public ETag
      expect(headers["If-None-Match"]).toBeUndefined();
      return new Response(JSON.stringify({ stargazers_count: 99 }), {
        status: 200,
        headers: { ETag: '"auth-etag"' },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const first = await githubRequest<{ stargazers_count: number }>("/repos/acme/etag-repo");
    expect(first.stargazers_count).toBe(42);

    const second = await githubRequest<{ stargazers_count: number }>("/repos/acme/etag-repo");
    expect(second.stargazers_count).toBe(42);

    const authed = await withGitHubToken("ghp_etag_isolated", () =>
      githubRequest<{ stargazers_count: number }>("/repos/acme/etag-repo"),
    );
    expect(authed.stargazers_count).toBe(99);
    clearGitHubEtagCache();
  });
});
