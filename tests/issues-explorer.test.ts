import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as issueCommentsGet } from "@/app/api/issues/comments/route";
import { GET as issueCountsGet } from "@/app/api/issues/counts/route";
import { GET as issueDetailGet } from "@/app/api/issues/detail/route";
import { GET as issuesListGet } from "@/app/api/issues/route";
import {
  buildIndividualIssueFallback,
  formatIssueDiscoveryFallback,
  isIssueDiscoveryQuestion,
  parseIssueDiscoverySpec,
  resolveOrdinalIssue,
} from "@/lib/assistant/issue-intelligence";
import { clearMemoryCache } from "@/lib/cache/memory";
import { clearGitHubEtagCache } from "@/lib/github/client";
import type { IssueComment, IssueDetail, IssueSummary } from "@/types";

function makeRepoMetadataResponse(overrides?: Record<string, unknown>) {
  return {
    id: 1,
    name: "next.js",
    full_name: "vercel/next.js",
    html_url: "https://github.com/vercel/next.js",
    description: "The React Framework",
    stargazers_count: 144000,
    forks_count: 32600,
    watchers_count: 1618,
    open_issues_count: 3500,
    language: "JavaScript",
    license: { name: "MIT", spdx_id: "MIT" },
    created_at: "2016-10-06T00:00:00Z",
    updated_at: "2026-12-15T00:00:00Z",
    default_branch: "canary",
    private: false,
    visibility: "public",
    has_issues: true,
    owner: {
      login: "vercel",
      avatar_url: "https://avatars.githubusercontent.com/u/14985020?v=4",
      html_url: "https://github.com/vercel",
    },
    ...overrides,
  };
}

function makeRawIssue(num: number, isPr = false, overrides?: Record<string, unknown>) {
  return {
    number: num,
    title: isPr ? `PR #${num}` : `Issue #${num}: Hydration mismatch`,
    state: "open",
    html_url: `https://github.com/vercel/next.js/${isPr ? "pull" : "issues"}/${num}`,
    created_at: "2026-12-10T10:00:00Z",
    updated_at: "2026-12-14T12:00:00Z",
    comments: 2,
    body: "Reproduction steps in TypeScript.",
    user: {
      login: "devuser",
      avatar_url: "https://avatars.githubusercontent.com/u/1?v=4",
      html_url: "https://github.com/devuser",
    },
    assignees: [],
    labels: [{ name: "good first issue", color: "7057f5", description: "Starter" }],
    milestone: null,
    ...(isPr ? { pull_request: { url: "https://api.github.com/repos/vercel/next.js/pulls/1" } } : {}),
    ...overrides,
  };
}

describe("Phase 2C.1 GitHub Issue Explorer & Pulse AI Issue Intelligence", () => {
  afterEach(() => {
    clearMemoryCache();
    clearGitHubEtagCache();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("excludes pull requests from REST issue listings and computes search-backed counts", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(typeof input === "string" ? input : input.toString());
        if (url.pathname === "/repos/vercel/next.js") {
          return new Response(JSON.stringify(makeRepoMetadataResponse()), { status: 200 });
        }
        if (url.pathname === "/repos/vercel/next.js/issues") {
          return new Response(
            JSON.stringify([
              makeRawIssue(101, true),
              makeRawIssue(102, false),
              makeRawIssue(103, true),
              makeRawIssue(104, false),
            ]),
            { status: 200 },
          );
        }
        if (url.pathname === "/search/issues") {
          const q = url.searchParams.get("q") ?? "";
          const count = q.includes("good first issue")
            ? 14
            : q.includes("help wanted")
              ? 28
              : q.includes("is:closed")
                ? 9120
                : 1840;
          return new Response(
            JSON.stringify({ total_count: count, items: [makeRawIssue(102, false)] }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }),
    );

    const listRes = await issuesListGet(
      new Request("http://localhost/api/issues?repo=vercel/next.js&state=open&perPage=25"),
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.items.map((i: IssueSummary) => i.number)).toEqual([102, 104]);
    expect(listJson.source).toBe("rest");

    const countsRes = await issueCountsGet(
      new Request("http://localhost/api/issues/counts?repo=vercel/next.js"),
    );
    expect(countsRes.status).toBe(200);
    const countsJson = await countsRes.json();
    expect(countsJson.openCount).toBe(1840);
    expect(countsJson.closedCount).toBe(9120);
    expect(countsJson.goodFirstIssueCount).toBe(14);
    expect(countsJson.helpWantedCount).toBe(28);
    // Must never use repository.open_issues_count (3500)
    expect(countsJson.openCount).not.toBe(3500);
  });

  it("handles repositories with issues disabled and rejects pull requests in detail view", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(typeof input === "string" ? input : input.toString());
        if (url.pathname === "/repos/org/no-issues") {
          return new Response(
            JSON.stringify(makeRepoMetadataResponse({ full_name: "org/no-issues", has_issues: false })),
            { status: 200 },
          );
        }
        if (url.pathname === "/repos/vercel/next.js") {
          return new Response(JSON.stringify(makeRepoMetadataResponse()), { status: 200 });
        }
        if (url.pathname === "/repos/vercel/next.js/issues/555") {
          return new Response(JSON.stringify(makeRawIssue(555, true)), { status: 200 });
        }
        if (url.pathname === "/repos/vercel/next.js/issues/777") {
          return new Response(JSON.stringify(makeRawIssue(777, false)), { status: 200 });
        }
        if (url.pathname === "/repos/vercel/next.js/issues/777/comments") {
          return new Response(
            JSON.stringify([
              {
                id: 1,
                body: "Please share a minimal reproduction.",
                created_at: "2026-12-11T10:00:00Z",
                updated_at: "2026-12-11T10:00:00Z",
                html_url: "https://github.com/vercel/next.js/issues/777#issuecomment-1",
                author_association: "MEMBER",
                user: {
                  login: "maintainer",
                  avatar_url: "https://avatars.githubusercontent.com/u/2?v=4",
                  html_url: "https://github.com/maintainer",
                },
              },
            ]),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }),
    );

    const disabledRes = await issuesListGet(
      new Request("http://localhost/api/issues?repo=org/no-issues"),
    );
    const disabledJson = await disabledRes.json();
    expect(disabledJson.issuesEnabled).toBe(false);

    const prAsIssueRes = await issueDetailGet(
      new Request("http://localhost/api/issues/detail?repo=vercel/next.js&number=555"),
    );
    expect(prAsIssueRes.status).toBe(404);

    const detailRes = await issueDetailGet(
      new Request("http://localhost/api/issues/detail?repo=vercel/next.js&number=777"),
    );
    expect(detailRes.status).toBe(200);

    const commentsRes = await issueCommentsGet(
      new Request("http://localhost/api/issues/comments?repo=vercel/next.js&number=777&page=1"),
    );
    expect(commentsRes.status).toBe(200);
    const commentsJson = await commentsRes.json();
    expect(commentsJson.items[0].authorAssociation).toBe("MEMBER");
  });

  it("parses issue discovery queries, resolves ordinal follow-ups, and builds grounded fallbacks", () => {
    expect(isIssueDiscoveryQuestion("Find five beginner-friendly issues")).toBe(true);
    expect(isIssueDiscoveryQuestion("What is the median issue response time?")).toBe(false);

    const spec = parseIssueDiscoverySpec("Find five unassigned bugs related to TypeScript");
    expect(spec.limit).toBe(5);
    expect(spec.labels).toContain("bug");
    expect(spec.assignment).toBe("unassigned");
    expect(spec.q).toBe("TypeScript");

    const sampleIssues: IssueSummary[] = [
      {
        number: 201,
        title: "First starter issue",
        state: "open",
        htmlUrl: "https://github.com/vercel/next.js/issues/201",
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-10T00:00:00Z",
        commentsCount: 1,
        author: null,
        assignees: [],
        labels: [{ name: "good first issue", color: "7057f5" }],
        milestone: null,
        bodyPreview: "Improve docs.",
      },
      {
        number: 202,
        title: "Second starter issue",
        state: "open",
        htmlUrl: "https://github.com/vercel/next.js/issues/202",
        createdAt: "2026-12-02T00:00:00Z",
        updatedAt: "2026-12-11T00:00:00Z",
        commentsCount: 0,
        author: null,
        assignees: [],
        labels: [{ name: "bug", color: "e55365" }],
        milestone: null,
        bodyPreview: "Fix type check.",
      },
    ];

    expect(resolveOrdinalIssue("Explain the second one", sampleIssues)?.number).toBe(202);
    const discoveryText = formatIssueDiscoveryFallback("vercel/next.js", sampleIssues, "Sampled 2 open issues.");
    expect(discoveryText).toContain("#201 — First starter issue");
    expect(discoveryText).toContain("#202 — Second starter issue");

    const detail: IssueDetail = {
      ...sampleIssues[1],
      body: "TypeScript narrows improperly in App Router.",
      linkedPulls: [],
    };
    const comments: IssueComment[] = [];
    expect(
      buildIndividualIssueFallback("Should I work on this issue?", "vercel/next.js", detail, comments),
    ).toContain("**Yes**");
    expect(
      buildIndividualIssueFallback("Draft a comment asking to work on it", "vercel/next.js", detail, comments),
    ).toContain("#202");
  });
});
