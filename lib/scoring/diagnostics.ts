import type { HealthScore, RepositoryAnalysis } from "@/types";

export type DiagnosticSeverity = "positive" | "warning" | "critical";

export interface DiagnosticItem {
  id: string;
  severity: DiagnosticSeverity;
  title: string;
  detail: string;
}

export function generateDiagnostics(
  analysis: RepositoryAnalysis,
  health: HealthScore,
): DiagnosticItem[] {
  const items: DiagnosticItem[] = [];

  const medianResponse = analysis.issues.medianFirstResponseHours;
  if (medianResponse !== null) {
    if (medianResponse <= 24) {
      items.push({
        id: "fast-response",
        severity: "positive",
        title: "Responsive issue triage",
        detail: `Median first human reply is ${medianResponse < 1 ? "<1h" : `${Math.round(medianResponse)}h`} across ${analysis.issues.responses} sampled replies.`,
      });
    } else if (medianResponse > 72) {
      items.push({
        id: "slow-response",
        severity: "warning",
        title: "Slow initial issue response",
        detail: `Median first human reply takes ${(medianResponse / 24).toFixed(1)} days in the recent sample.`,
      });
    }
  }

  const { replied, confirmedNoReply } = analysis.issues.responseOutcomes;
  if (confirmedNoReply > 0 && confirmedNoReply >= replied) {
    items.push({
      id: "unanswered-issues",
      severity: "warning",
      title: "High unanswered issue ratio",
      detail: `${confirmedNoReply} of ${replied + confirmedNoReply} resolved-check issues had no human reply observed.`,
    });
  }

  const busFactor = analysis.contributors.busFactor50;
  const topShare = analysis.contributors.topSharePct;
  if (busFactor !== null && busFactor !== undefined) {
    if (busFactor <= 1 || (topShare !== null && topShare !== undefined && topShare >= 65)) {
      items.push({
        id: "concentrated-ownership",
        severity: "critical",
        title: "Concentrated maintainer risk",
        detail:
          topShare !== null && topShare !== undefined
            ? `Top contributor accounts for ${topShare}% of sampled contributions (bus factor ${busFactor}).`
            : `Bus factor is ${busFactor} in the top-100 contributors sample.`,
      });
    } else if (busFactor >= 5) {
      items.push({
        id: "distributed-ownership",
        severity: "positive",
        title: "Distributed contributor base",
        detail: `${busFactor} authors account for 50% of sampled top-100 contributions.`,
      });
    }
  }

  const prMergeHours = analysis.pulls.medianMergeHours;
  if (prMergeHours !== null && prMergeHours !== undefined) {
    if (prMergeHours <= 48) {
      items.push({
        id: "fast-pr-merge",
        severity: "positive",
        title: "Healthy PR merge velocity",
        detail: `Sampled pull requests merge in a median of ${prMergeHours < 24 ? `${Math.round(prMergeHours)}h` : `${(prMergeHours / 24).toFixed(1)}d`}.`,
      });
    } else if (prMergeHours > 168) {
      items.push({
        id: "slow-pr-merge",
        severity: "warning",
        title: "Long PR merge cycle",
        detail: `Sampled pull requests take a median of ${(prMergeHours / 24).toFixed(1)} days to merge.`,
      });
    }
  }

  const latestRelease = analysis.releases.latest?.published_at;
  if (latestRelease) {
    const daysSinceRelease = (Date.now() - new Date(latestRelease).getTime()) / 86_400_000;
    if (Number.isFinite(daysSinceRelease)) {
      if (daysSinceRelease <= 60) {
        items.push({
          id: "recent-release",
          severity: "positive",
          title: "Active release cadence",
          detail: `Latest stable release was published ${Math.max(0, Math.floor(daysSinceRelease))} days ago.`,
        });
      } else if (daysSinceRelease > 180) {
        items.push({
          id: "stale-release",
          severity: "warning",
          title: "No recent stable release",
          detail: `Latest stable release was ${Math.floor(daysSinceRelease)} days ago.`,
        });
      }
    }
  }

  const commits12w = analysis.activity.weekly.slice(-12).reduce((sum, week) => sum + week.total, 0);
  if (analysis.activity.weekly.length > 0 && commits12w === 0) {
    items.push({
      id: "no-recent-commits",
      severity: "critical",
      title: "No commits in the last 12 weeks",
      detail: "Recent commit activity is zero; verify whether maintenance moved or paused.",
    });
  }

  if (items.length === 0 && health.score !== null) {
    items.push({
      id: "baseline-health",
      severity: health.score >= 70 ? "positive" : "warning",
      title: health.score >= 70 ? "Steady baseline signals" : "Mixed maintenance signals",
      detail: `Overall health heuristic is ${health.score}/100 with ${health.coverage}% metric coverage.`,
    });
  }

  const order: Record<DiagnosticSeverity, number> = {
    critical: 0,
    warning: 1,
    positive: 2,
  };
  return items.sort((a, b) => order[a.severity] - order[b.severity]).slice(0, 4);
}
