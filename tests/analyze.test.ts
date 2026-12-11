import { afterEach, describe, expect, it, vi } from "vitest";
import { analyzeRepository } from "@/lib/github/analyze";
import type { RepositoryMetadata } from "@/types";

const metadata: RepositoryMetadata = {
  id: 1,
  name: "repo",
  full_name: "new-owner/repo",
  html_url: "https://github.com/new-owner/repo",
  description: null,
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
  it("uses the canonical repository after transfers and first human comments only", async () => {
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
      if (url.pathname.endsWith("/issues/comments")) {
        payload = [
          { issue_url: "https://api.github.com/repos/new-owner/repo/issues/12", created_at: "2024-01-01T01:00:00Z", user: { login: "issue-author", type: "User" } },
          { issue_url: "https://api.github.com/repos/new-owner/repo/issues/12", created_at: "2024-01-01T02:00:00Z", user: { login: "automation[bot]", type: "Bot" } },
          { issue_url: "https://api.github.com/repos/new-owner/repo/issues/12", created_at: "2024-01-01T03:00:00Z", user: { login: "maintainer", type: "User" } },
        ];
      }
      return new Response(JSON.stringify(payload), { status: 200 });
    }));

    const analysis = await analyzeRepository("old-owner/repo", metadata);
    expect(analysis.activity.participation).toEqual({ owner: [1, 2], all: [3, 4] });
    expect(analysis.issues.responses).toBe(1);
    expect(analysis.issues.medianFirstResponseHours).toBe(3);
    expect(analysis.issues.unanswered).toBe(0);
    expect(calls).toContain("/repos/old-owner/repo/stats/participation");
  });
});
