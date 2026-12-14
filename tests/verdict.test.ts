import { describe, expect, it } from "vitest";
import { computeAdoptionVerdict } from "@/lib/scoring/verdict";
import type { HealthScore, RepositoryAnalysis } from "@/types";

function sampleRepo(language: string | null = "TypeScript"): RepositoryAnalysis {
  const now = new Date().toISOString();
  return {
    repository: {
      id: 1,
      name: "vite",
      full_name: "vitejs/vite",
      html_url: "https://github.com/vitejs/vite",
      description: "Next generation frontend tooling.",
      stargazers_count: 70000,
      forks_count: 6000,
      watchers_count: 70000,
      open_issues_count: 400,
      language,
      license: { name: "MIT", spdx_id: "MIT" },
      created_at: "2020-04-21T00:00:00Z",
      updated_at: now,
      default_branch: "main",
      owner: {
        login: "vitejs",
        avatar_url: "https://avatars.githubusercontent.com/u/65625612?v=4",
        html_url: "https://github.com/vitejs",
      },
    },
    activity: {
      weekly: [{ week: 1700000000, total: 35, days: [5, 5, 5, 5, 5, 5, 5] }],
      participation: null,
      contributorActivity: [],
      coverage: "complete",
    },
    issues: {
      sampled: 10,
      open: 4,
      closed: 6,
      unanswered: 1,
      averageFirstResponseHours: 6,
      medianFirstResponseHours: 4,
      averageClosingDays: 2,
      medianClosingDays: 1,
      responses: 8,
      responseOutcomes: { sampled: 10, replied: 8, confirmedNoReply: 1, incomplete: 1 },
      responseSamplingMethod: "issue-specific-v1",
      trend: [],
      coverage: "sampled",
    },
    pulls: { sampled: 10, open: 2, closed: 8, merged: 7, trend: [], coverage: "sampled" },
    contributors: { totalSampled: 40, top: [], busFactor50: 5, topSharePct: 20, coverage: "top-100" },
    releases: { items: [], totalSampled: 0, latest: null, monthly: [], coverage: "sampled" },
    analyzedAt: now,
    cache: { source: "fresh", expiresAt: now },
  };
}

describe("Adoption verdict", () => {
  it("marks healthy distributed repositories as Production-ready", () => {
    const analysis = sampleRepo("TypeScript");
    const health: HealthScore = { score: 84, coverage: 100, metrics: [] };
    const verdict = computeAdoptionVerdict(analysis, health);

    expect(verdict.tier).toBe("ready");
    expect(verdict.label).toBe("Production-ready");
    expect(verdict.suggestions.length).toBe(2);
    expect(verdict.suggestions).not.toContain("vitejs/vite");
  });

  it("flags single-maintainer concentration as caution", () => {
    const analysis = sampleRepo("Python");
    analysis.contributors.busFactor50 = 1;
    const health: HealthScore = { score: 80, coverage: 100, metrics: [] };
    const verdict = computeAdoptionVerdict(analysis, health);

    expect(verdict.tier).toBe("caution");
    expect(verdict.label).toBe("Watch maintainer concentration");
    expect(verdict.suggestions).toEqual(["fastapi/fastapi", "pallets/flask"]);
  });

  it("marks low-coverage scores as Limited data available", () => {
    const analysis = sampleRepo("TypeScript");
    const health: HealthScore = {
      score: 99,
      coverage: 15,
      metrics: [
        { key: "engagement", label: "Community engagement", score: 99, weight: 0.15, explanation: "Stars" },
      ],
    };
    const verdict = computeAdoptionVerdict(analysis, health);

    expect(verdict.tier).toBe("caution");
    expect(verdict.label).toBe("Limited data available");
    expect(verdict.summary).toContain("1 of 6 weighted signals");
  });

  it("flags low score or stalled commits as risk", () => {
    const analysis = sampleRepo("Go");
    analysis.activity.weekly = [{ week: 1700000000, total: 0, days: [0, 0, 0, 0, 0, 0, 0] }];
    const health: HealthScore = { score: 35, coverage: 100, metrics: [] };
    const verdict = computeAdoptionVerdict(analysis, health);

    expect(verdict.tier).toBe("risk");
    expect(verdict.label).toBe("Evaluate carefully");
  });
});
