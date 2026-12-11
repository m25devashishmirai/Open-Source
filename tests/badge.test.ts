import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildRepositoryBadgeSvg, renderBadgeSvg } from "@/lib/badge/svg";
import { GitHubApiError } from "@/lib/github/client";
import type { HealthScore, RepositoryAnalysis } from "@/types";

const getAnalysisMock = vi.fn();

vi.mock("@/lib/cache/analysis", () => ({
  getAnalysis: (...args: unknown[]) => getAnalysisMock(...args),
}));

import { GET } from "@/app/api/badge/[...repository]/route";

function sampleAnalysis(medianFirstResponseHours: number | null = 4): RepositoryAnalysis {
  const now = new Date().toISOString();
  return {
    repository: {
      id: 1,
      name: "react",
      full_name: "facebook/react",
      html_url: "https://github.com/facebook/react",
      description: "React",
      stargazers_count: 200000,
      forks_count: 40000,
      watchers_count: 200000,
      open_issues_count: 900,
      language: "JavaScript",
      license: { name: "MIT", spdx_id: "MIT" },
      created_at: "2013-05-24T16:15:54Z",
      updated_at: now,
      default_branch: "main",
      owner: {
        login: "facebook",
        avatar_url: "https://avatars.githubusercontent.com/u/69631?v=4",
        html_url: "https://github.com/facebook",
      },
    },
    activity: {
      weekly: Array.from({ length: 12 }, (_, idx) => ({
        week: 1700000000 + idx * 604800,
        total: 20,
        days: [3, 3, 3, 3, 3, 3, 2],
      })),
      participation: { owner: [1], all: [20] },
      contributorActivity: [],
      coverage: "complete",
    },
    issues: {
      sampled: 10,
      open: 4,
      closed: 6,
      unanswered: 1,
      averageFirstResponseHours: 6,
      medianFirstResponseHours,
      averageClosingDays: 2,
      medianClosingDays: 1.5,
      responses: 8,
      responseOutcomes: { sampled: 10, replied: 8, confirmedNoReply: 1, incomplete: 1 },
      responseSamplingMethod: "issue-specific-v1",
      trend: [],
      coverage: "sampled",
    },
    pulls: { sampled: 10, open: 2, closed: 8, merged: 7, trend: [], coverage: "sampled" },
    contributors: {
      totalSampled: 30,
      top: [
        {
          login: "alice",
          avatar_url: "https://avatars.githubusercontent.com/u/1?v=4",
          html_url: "https://github.com/alice",
          contributions: 100,
        },
      ],
      coverage: "top-100",
    },
    releases: {
      items: [
        {
          id: 1,
          name: "v19.0.0",
          tag_name: "v19.0.0",
          html_url: "https://github.com/facebook/react/releases/tag/v19.0.0",
          published_at: now,
          draft: false,
          prerelease: false,
        },
      ],
      totalSampled: 1,
      latest: null,
      monthly: [],
      coverage: "sampled",
    },
    analyzedAt: now,
    cache: { source: "fresh", expiresAt: now },
  };
}

describe("SVG badge rendering", () => {
  beforeEach(() => {
    getAnalysisMock.mockReset();
  });

  it("escapes XML special characters in labels and values", () => {
    const svg = renderBadgeSvg({
      label: 'a&b <test>',
      value: '100 "ok"',
      color: "#16a34a",
    });
    expect(svg).toContain("a&amp;b &lt;test&gt;");
    expect(svg).toContain("100 &quot;ok&quot;");
    expect(svg).toContain('role="img"');
  });

  it("builds health and response badges with threshold colors", () => {
    const analysis = sampleAnalysis(4);
    const highHealth: HealthScore = { score: 85, coverage: 100, metrics: [] };
    const lowHealth: HealthScore = { score: 32, coverage: 100, metrics: [] };

    expect(buildRepositoryBadgeSvg(analysis, highHealth, "health")).toContain("#16a34a");
    expect(buildRepositoryBadgeSvg(analysis, highHealth, "health")).toContain("85/100");
    expect(buildRepositoryBadgeSvg(analysis, lowHealth, "health")).toContain("#dc2626");
    expect(buildRepositoryBadgeSvg(analysis, highHealth, "response")).toContain("4h");
  });

  it("serves SVG badge from GET /api/badge/[...repository]", async () => {
    getAnalysisMock.mockResolvedValue(sampleAnalysis(12));
    const response = await GET(new Request("http://localhost:3000/api/badge/facebook/react"), {
      params: Promise.resolve({ repository: ["facebook", "react"] }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("image/svg+xml");
    expect(response.headers.get("Cache-Control")).toContain("max-age=1800");
    const body = await response.text();
    expect(body).toContain("pulse health");
    expect(body).toContain("/100");
  });

  it("returns an SVG badge for 404 and invalid repository inputs", async () => {
    getAnalysisMock.mockRejectedValue(new GitHubApiError("Not found", 404));
    const notFound = await GET(new Request("http://localhost:3000/api/badge/org/missing"), {
      params: Promise.resolve({ repository: ["org", "missing"] }),
    });
    expect(notFound.status).toBe(404);
    expect(notFound.headers.get("Content-Type")).toContain("image/svg+xml");
    expect(await notFound.text()).toContain("not found");

    const invalid = await GET(new Request("http://localhost:3000/api/badge/onlyone"), {
      params: Promise.resolve({ repository: ["onlyone"] }),
    });
    expect(invalid.status).toBe(400);
    expect(await invalid.text()).toContain("invalid repo");
  });
});
