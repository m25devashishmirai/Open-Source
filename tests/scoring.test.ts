import { describe, expect, it } from "vitest";
import { calculateHealth } from "@/lib/scoring/health";
import type { RepositoryAnalysis } from "@/types";

const base: RepositoryAnalysis = {
  repository: {
    id: 1, name: "app", full_name: "acme/app", html_url: "https://github.com/acme/app",
    description: null, stargazers_count: 1000, forks_count: 100, watchers_count: 0,
    open_issues_count: 4, language: "TypeScript", license: null,
    created_at: "2020-01-01T00:00:00Z", updated_at: "2024-01-01T00:00:00Z",
    default_branch: "main", owner: { login: "acme", avatar_url: "", html_url: "" },
  },
  activity: { weekly: [{ week: 1, total: 60, days: [] }], participation: null, contributorActivity: [], coverage: "partial" },
  issues: {
    sampled: 1, open: 1, closed: 0, unanswered: 0, averageFirstResponseHours: 4,
    medianFirstResponseHours: 4, averageClosingDays: null, medianClosingDays: null,
    responses: 1, trend: [], coverage: "sampled",
    responseOutcomes: { sampled: 1, replied: 1, confirmedNoReply: 0, incomplete: 0 },
    responseSamplingMethod: "issue-specific-v1",
  },
  pulls: { sampled: 0, open: 0, closed: 0, merged: 0, trend: [], coverage: "sampled" },
  contributors: { totalSampled: 2, top: [{ login: "a", avatar_url: "", html_url: "", contributions: 3 }], coverage: "top-100" },
  releases: { items: [], totalSampled: 0, latest: null, monthly: [], coverage: "sampled" },
  analyzedAt: "2024-01-01T00:00:00Z",
  cache: { source: "fresh", expiresAt: "2024-01-01T00:00:00Z" },
};

describe("health score", () => {
  it("renormalizes weights for missing metrics rather than scoring them as zero", () => {
    const result = calculateHealth(base);
    expect(result.score).not.toBeNull();
    expect(result.coverage).toBe(70);
    expect(result.metrics.find((metric) => metric.key === "releases")?.label).toBe("Release recency");
    expect(result.metrics.find((metric) => metric.key === "resolution")?.score).toBeNull();
    expect(result.metrics.find((metric) => metric.key === "releases")?.score).toBeNull();
  });

  it("treats known zero engagement as a valid zero score", () => {
    const result = calculateHealth({
      ...base,
      activity: { weekly: [], participation: null, contributorActivity: [], coverage: "unavailable" },
      issues: { ...base.issues, medianFirstResponseHours: null, medianClosingDays: null },
      contributors: { totalSampled: 0, top: [], coverage: "unavailable" },
      releases: { items: [], totalSampled: 0, latest: null, monthly: [], coverage: "sampled" },
      repository: { ...base.repository, stargazers_count: 0, forks_count: 0 },
    });
    expect(result.score).toBe(0);
    expect(result.coverage).toBe(15);
  });
});
