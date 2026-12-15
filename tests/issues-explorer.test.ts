import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as issueCommentsGet } from "@/app/api/issues/comments/route";
import { GET as issueCountsGet } from "@/app/api/issues/counts/route";
import { GET as issueDetailGet } from "@/app/api/issues/detail/route";
import { GET as issuesListGet } from "@/app/api/issues/route";
import {
  alignRecommendedOrder,
  buildIndividualIssueFallback,
  buildIssueComparisonFallback,
  fetchIssueCandidates,
  formatIssueDiscoveryFallback,
  isIssueDiscoveryQuestion,
  parseIssueDiscoverySpec,
  resolveOrdinalIssue,
} from "@/lib/assistant/issue-intelligence";
import { clearMemoryCache } from "@/lib/cache/memory";
import { clearGitHubEtagCache, withGitHubToken } from "@/lib/github/client";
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

  it("supports GraphQL cursor pagination for 24,766+ issues and REST continuation past 1,000 records", async () => {
    // 1. Authenticated GraphQL pagination (24,766 closed issues, forward + backward)
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(typeof input === "string" ? input : input.toString());
        if (url.pathname === "/repos/vercel/next.js") {
          return new Response(JSON.stringify(makeRepoMetadataResponse()), { status: 200 });
        }
        if (url.pathname === "/graphql") {
          const body = JSON.parse(String(init?.body ?? "{}")) as {
            variables?: { after?: string | null; before?: string | null; first?: number | null };
          };
          const after = body.variables?.after;
          const before = body.variables?.before;
          if (after === "expired-cursor") {
            return new Response(
              JSON.stringify({ errors: [{ message: "Invalid cursor", type: "NOT_FOUND" }] }),
              { status: 200 },
            );
          }
          const startNum = after ? 9000 : before ? 10000 : 10000;
          const nodes = Array.from({ length: 25 }, (_, i) => ({
            number: startNum - i,
            title: `GraphQL Issue #${startNum - i}`,
            state: "CLOSED" as const,
            url: `https://github.com/vercel/next.js/issues/${startNum - i}`,
            createdAt: "2026-10-01T00:00:00Z",
            updatedAt: "2026-11-01T00:00:00Z",
            bodyText: "Closed issue details",
            comments: { totalCount: 1 },
            author: null,
            assignees: { nodes: [] },
            labels: { nodes: [] },
            milestone: null,
          }));
          return new Response(
            JSON.stringify({
              data: {
                repository: {
                  hasIssuesEnabled: true,
                  issues: {
                    totalCount: 24766,
                    pageInfo: {
                      hasNextPage: true,
                      hasPreviousPage: Boolean(after),
                      startCursor: "c-start",
                      endCursor: "c-end-page1",
                    },
                    nodes,
                  },
                },
              },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }),
    );

    const gqlPage1 = await withGitHubToken("ghp_gql_test", () =>
      issuesListGet(new Request("http://localhost/api/issues?repo=vercel/next.js&state=closed&perPage=25")),
    );
    expect(gqlPage1.status).toBe(200);
    const gqlJson1 = await gqlPage1.json();
    expect(gqlJson1.source).toBe("graphql");
    expect(gqlJson1.totalCount).toBe(24766);
    expect(gqlJson1.nextCursor).toBe("gql:after:c-end-page1");

    const gqlPage2 = await withGitHubToken("ghp_gql_test", () =>
      issuesListGet(
        new Request(
          `http://localhost/api/issues?repo=vercel/next.js&state=closed&perPage=25&cursor=${encodeURIComponent(gqlJson1.nextCursor)}`,
        ),
      ),
    );
    const gqlJson2 = await gqlPage2.json();
    expect(gqlJson2.items[0].number).toBe(9000);
    expect(gqlJson2.hasPrevPage).toBe(true);

    const badCursorRes = await withGitHubToken("ghp_gql_test", () =>
      issuesListGet(
        new Request(
          "http://localhost/api/issues?repo=vercel/next.js&state=closed&cursor=gql%3Aafter%3Aexpired-cursor",
        ),
      ),
    );
    expect(badCursorRes.status).toBe(400);

    // 2. Anonymous REST continuation past 1,000 upstream records without rescanning page 1
    clearMemoryCache();
    const fetchedRestPages: number[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(typeof input === "string" ? input : input.toString());
        if (url.pathname === "/repos/vercel/next.js") {
          return new Response(JSON.stringify(makeRepoMetadataResponse()), { status: 200 });
        }
        if (url.pathname === "/repos/vercel/next.js/issues") {
          const restPage = Number(url.searchParams.get("page") ?? "1");
          fetchedRestPages.push(restPage);
          // Pages 1..8 are 100% pull requests; Page 9..13 have pure issues (past 800-1,200+ upstream records)
          const isPrPage = restPage <= 8;
          const rows = Array.from({ length: 100 }, (_, idx) =>
            makeRawIssue(restPage * 1000 + idx, isPrPage),
          );
          return new Response(JSON.stringify(rows), { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }),
    );

    const restPage1 = await issuesListGet(
      new Request("http://localhost/api/issues?repo=vercel/next.js&state=open&perPage=25"),
    );
    const restJson1 = await restPage1.json();
    expect(restJson1.source).toBe("rest");
    expect(restJson1.items.length).toBe(25);
    expect(restJson1.items[0].number).toBe(9000);
    expect(restJson1.nextCursor).toBe("rest:9:25:2");

    // Next cursor resumes directly at restPage=9, offset=25 (never rescanning pages 1..8)
    fetchedRestPages.length = 0;
    const restPage2 = await issuesListGet(
      new Request(
        `http://localhost/api/issues?repo=vercel/next.js&state=open&perPage=25&cursor=${encodeURIComponent(restJson1.nextCursor)}`,
      ),
    );
    const restJson2 = await restPage2.json();
    expect(fetchedRestPages).toEqual([9]);
    expect(restJson2.items[0].number).toBe(9025);
    expect(restJson2.nextCursor).toBe("rest:9:50:3");
  });

  it("aligns ranked order, enforces Conditional verdict on merged related PRs, and avoids silent substitutions", async () => {
    const candidates: IssueSummary[] = [
      {
        number: 10,
        title: "First candidate",
        state: "open",
        htmlUrl: "https://github.com/vercel/next.js/issues/10",
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-10T00:00:00Z",
        commentsCount: 0,
        author: null,
        assignees: [],
        labels: [],
        milestone: null,
        bodyPreview: "",
      },
      {
        number: 20,
        title: "Second candidate",
        state: "open",
        htmlUrl: "https://github.com/vercel/next.js/issues/20",
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-10T00:00:00Z",
        commentsCount: 1,
        author: null,
        assignees: [],
        labels: [],
        milestone: null,
        bodyPreview: "",
      },
    ];
    const reordered = alignRecommendedOrder("1. #20 — Second\n2. #10 — First", candidates);
    expect(reordered.map((c) => c.number)).toEqual([20, 10]);
    expect(resolveOrdinalIssue("Explain the second one", reordered)?.number).toBe(10);

    // Merged related PR on an open issue (#53473 regression) -> Conditional verdict
    const openWithMergedPr: IssueDetail = {
      ...candidates[0],
      number: 53473,
      body: "Issue still open.",
      linkedPulls: [
        {
          number: 68770,
          title: "Related fix",
          state: "closed",
          merged: true,
          htmlUrl: "https://github.com/vercel/next.js/pull/68770",
        },
      ],
    };
    const verdict = buildIndividualIssueFallback(
      "Should I work on this issue?",
      "vercel/next.js",
      openWithMergedPr,
      [],
    );
    expect(verdict).toContain("Conditional");
    expect(verdict).toContain("related pull request was merged, but **#53473** remains open");

    // Comparison fallback
    expect(buildIssueComparisonFallback("Compare the first and second", "vercel/next.js", reordered)).toContain(
      "#20",
    );

    // No silent substitution when exact discovery filter returns 0 matches
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ items: [], totalCount: 0, searchLimited: false, issuesEnabled: true }), { status: 200 })),
    );
    vi.stubGlobal("window", {});
    const emptyDiscovery = await fetchIssueCandidates(
      "vercel/next.js",
      parseIssueDiscoverySpec("Find three beginner-friendly issues"),
      new AbortController().signal,
    );
    expect(emptyDiscovery.items).toEqual([]);
    expect(emptyDiscovery.noExactMatch).toBe(true);
  });
});
