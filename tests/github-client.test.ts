import { afterEach, describe, expect, it, vi } from "vitest";
import { githubPaginate, githubRequest, GitHubApiError, withGitHubToken } from "@/lib/github/client";

afterEach(() => vi.unstubAllGlobals());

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

  it("retries transient server failures with bounded exponential delay", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = githubRequest<{ ok: boolean }>("/repos/acme/app");
    await vi.advanceTimersByTimeAsync(500);
    await expect(result).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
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
    vi.useRealTimers();
  });

  it("surfaces API status without exposing response bodies", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("private response", { status: 404 })));
    await expect(githubRequest("/repos/acme/missing")).rejects.toMatchObject({
      name: "GitHubApiError",
      status: 404,
      message: "Repository not found or it is not publicly accessible.",
    } satisfies Partial<GitHubApiError>);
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
});
