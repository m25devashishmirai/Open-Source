import type { HealthScore, RepositoryAnalysis } from "@/types";
import type { AssistantIntent } from "./intent-classifier";

export interface ConversationTurn {
  role: "user" | "assistant";
  text: string;
}

export function buildQuestionContext(params: {
  question: string;
  intent: AssistantIntent;
  analysis: RepositoryAnalysis;
  health: HealthScore;
  recentTurns: ConversationTurn[];
}): { prompt: string; contextMs: number } {
  const start = typeof performance !== "undefined" ? performance.now() : Date.now();
  const { question, analysis, health, recentTurns } = params;
  const q = question.toLowerCase();

  const wantsIssues = /\b(issue|response|reply|replies|close|closing|unanswered|pr|pull|merge)\b/.test(q);
  const wantsContributors = /\b(contributor|author|maintainer|bus\s*factor|commit|activity)\b/.test(q);
  const wantsReleases = /\b(release|version|tag|cadence|changelog)\b/.test(q);

  const scopedContext: Record<string, unknown> = {
    repository: analysis.repository.full_name,
    analyzedAt: analysis.analyzedAt,
    healthScore: health.score,
    coveragePct: health.coverage,
    signals: health.metrics.map((m) => ({
      label: m.label,
      score: m.score, // numeric 0 is measured zero; null is unavailable
    })),
  };

  if (wantsIssues || (!wantsContributors && !wantsReleases)) {
    scopedContext.issues = {
      sampled: analysis.issues.sampled,
      open: analysis.issues.open,
      closed: analysis.issues.closed,
      observedReplies: analysis.issues.responses,
      medianFirstResponseHours: analysis.issues.medianFirstResponseHours,
      medianClosingDays: analysis.issues.medianClosingDays,
      incompleteCoverageCount: analysis.issues.responseOutcomes.incomplete,
    };
    scopedContext.pullRequests = {
      sampled: analysis.pulls.sampled,
      merged: analysis.pulls.merged,
      closed: analysis.pulls.closed,
      medianMergeHours: analysis.pulls.medianMergeHours ?? null,
      mergeRatePct: analysis.pulls.mergeRatePct ?? null,
    };
  }

  if (wantsContributors || (!wantsIssues && !wantsReleases)) {
    scopedContext.contributors = {
      totalSampled: analysis.contributors.totalSampled,
      busFactor50: analysis.contributors.busFactor50 ?? null,
      topSharePct: analysis.contributors.topSharePct ?? null,
      top3: analysis.contributors.top.slice(0, 3).map((c) => ({
        login: c.login,
        contributions: c.contributions,
      })),
    };
    scopedContext.commits12w =
      analysis.activity.weekly.length > 0
        ? analysis.activity.weekly.slice(-12).reduce((sum, w) => sum + w.total, 0)
        : null;
  }

  if (wantsReleases || (!wantsIssues && !wantsContributors)) {
    scopedContext.releases = {
      totalSampled: analysis.releases.totalSampled,
      count12m: analysis.releases.monthly.reduce((sum, m) => sum + m.count, 0),
      latestTag: analysis.releases.latest?.tag_name ?? null,
      latestPublishedAt: analysis.releases.latest?.published_at ?? null,
      coverage: analysis.releases.coverage,
    };
  }

  const boundedHistory = recentTurns
    .slice(-4)
    .map((turn) => `${turn.role === "user" ? "User" : "Assistant"}: ${turn.text.slice(0, 260)}`)
    .join("\n");

  const prompt = [
    "Answer concisely (50-120 words, direct answer first, markdown bullets where helpful) using ONLY the supplied Pulse report.",
    "Rules: Numeric 0 is a valid measured score, NOT missing data. Null means unavailable. Never invent missing fields or claim production suitability.",
    `Report: ${JSON.stringify(scopedContext)}`,
    boundedHistory ? `Recent conversation:\n${boundedHistory}` : null,
    `Question: ${JSON.stringify(question)}`,
  ]
    .filter(Boolean)
    .join("\n");

  const contextMs = Math.max(0, (typeof performance !== "undefined" ? performance.now() : Date.now()) - start);
  return { prompt, contextMs };
}
