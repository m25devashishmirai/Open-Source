import { afterEach, describe, expect, it, vi } from "vitest";
import { analyzeRepository } from "@/lib/github/analyze";
import type { RepositoryMetadata } from "@/types";

const metadata: RepositoryMetadata = {
  id: 1,
  name: "repo",
  full_name: "new-owner/repo",
  html_url: "https://github.com/new-owner/repo",
  description: null,
  private: false,
  visibility: "public",
  stargazers_count: 100,
  forks_count: 20,
  watchers_count: 5,
  open_issues_count: 1,
  language: "TypeScript",
  license: null,
  created_at: "2020-01-01T00:00:00Z",
  updated_at: "2024-01-01T00:00:00Z",
  default_branch: "main",
  owner: { login: "new-owner", avatar_url: "", html_url: "" },
};

afterEach(() => vi.unstubAllGlobals());

describe("repository analysis normalization", () => {
  it("finds an older reply on its issue even when repository-wide recent comments omit it", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      calls.push(url.pathname);
      let payload: unknown = [];
      if (url.pathname.endsWith("/stats/participation")) payload = { owner: [1, 2], all: [3, 4] };
      if (url.pathname.endsWith("/issues")) {
        payload = [{
          number: 12,
          state: "open",
          created_at: "2024-01-01T00:00:00Z",
          closed_at: null,
          user: { login: "issue-author" },
        }];
      }
      if (url.pathname.endsWith("/issues/12/comments")) {
        payload = [
          { created_at: "2024-01-01T03:00:00Z", user: { login: "maintainer", type: "User" } },
        ];
      }
      return new Response(JSON.stringify(payload), { status: 200 });
    }));

    const analysis = await analyzeRepository("old-owner/repo", metadata);
    expect(analysis.activity.participation).toEqual({ owner: [1, 2], all: [3, 4] });
    expect(analysis.issues.responses).toBe(1);
    expect(analysis.issues.medianFirstResponseHours).toBe(3);
    expect(analysis.issues.unanswered).toBe(0);
    expect(analysis.issues.responseOutcomes).toEqual({ sampled: 1, replied: 1, confirmedNoReply: 0, incomplete: 0 });
    expect(calls).toContain("/repos/old-owner/repo/stats/participation");
    expect(calls).toContain("/repos/new-owner/repo/issues/12/comments");
    expect(calls).not.toContain("/repos/old-owner/repo/issues/comments");
  });

  it("ignores author and bot comments before the earliest human response", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      let payload: unknown = [];
      if (url.pathname.endsWith("/issues")) payload = [{
        number: 12, state: "open", created_at: "2024-01-01T00:00:00Z",
        closed_at: null, user: { login: "issue-author" },
      }];
      if (url.pathname.endsWith("/issues/12/comments")) payload = [
        { created_at: "2024-01-01T01:00:00Z", user: { login: "issue-author", type: "User" } },
        { created_at: "2024-01-01T02:00:00Z", user: { login: "automation[bot]", type: "Bot" } },
        { created_at: "2024-01-01T03:00:00Z", user: { login: "maintainer", type: "User" } },
      ];
      return new Response(JSON.stringify(payload), { status: 200 });
    }));

    const analysis = await analyzeRepository("old-owner/repo", metadata);
    expect(analysis.issues.medianFirstResponseHours).toBe(3);
    expect(analysis.issues.responseOutcomes).toEqual({ sampled: 1, replied: 1, confirmedNoReply: 0, incomplete: 0 });
  });

  it("counts a complete comment page with no human response as unanswered", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      let payload: unknown = [];
      if (url.pathname.endsWith("/issues")) payload = [{
        number: 12, state: "open", created_at: "2024-01-01T00:00:00Z",
        closed_at: null, user: { login: "issue-author" },
      }];
      return new Response(JSON.stringify(payload), { status: 200 });
    }));

    const analysis = await analyzeRepository("old-owner/repo", metadata);
    expect(analysis.issues.unanswered).toBe(1);
    expect(analysis.issues.responseOutcomes).toEqual({ sampled: 1, replied: 0, confirmedNoReply: 1, incomplete: 0 });
  });

  it("does not count failed or truncated comment coverage as unanswered", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      calls.push(url.pathname + url.search);
      let payload: unknown = [];
      if (url.pathname.endsWith("/issues")) payload = [{
        number: 12, state: "open", created_at: "2024-01-01T00:00:00Z",
        closed_at: null, user: { login: "issue-author" },
      }];
      if (url.pathname.endsWith("/issues/12/comments")) {
        return new Response("Not found", { status: 404 });
      }
      return new Response(JSON.stringify(payload), { status: 200 });
    }));

    const analysis = await analyzeRepository("old-owner/repo", metadata);
    expect(analysis.issues.responses).toBe(0);
    expect(analysis.issues.medianFirstResponseHours).toBeNull();
    expect(analysis.issues.unanswered).toBe(0);
    expect(analysis.issues.responseOutcomes).toEqual({ sampled: 1, replied: 0, confirmedNoReply: 0, incomplete: 1 });
    expect(calls.filter((call) => call.startsWith("/repos/new-owner/repo/issues/12/comments"))).toHaveLength(1);
  });

  it("marks a full comment page without a reply as incomplete", async () => {
    const commentRequestUrls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      let payload: unknown = [];
      if (url.pathname.endsWith("/issues")) payload = [{
        number: 12, state: "open", created_at: "2024-01-01T00:00:00Z",
        closed_at: null, user: { login: "issue-author" },
      }];
      if (url.pathname.endsWith("/issues/12/comments")) {
        commentRequestUrls.push(url.search);
        payload = Array.from({ length: 100 }, (_, index) => ({
          created_at: new Date(Date.UTC(2024, 0, 1, 0, index)).toISOString(),
          user: { login: "issue-author", type: "User" },
        }));
      }
      return new Response(JSON.stringify(payload), { status: 200 });
    }));

    const analysis = await analyzeRepository("old-owner/repo", metadata);
    expect(analysis.issues.unanswered).toBe(0);
    expect(analysis.issues.responseOutcomes).toEqual({ sampled: 1, replied: 0, confirmedNoReply: 0, incomplete: 1 });
    expect(commentRequestUrls).toHaveLength(1);
    expect(commentRequestUrls[0]).toContain("page=1");
  });
});
