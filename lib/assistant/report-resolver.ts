import { formatDate, formatDuration, formatNumber } from "@/components/dashboard/formatters";
import type { HealthScore, RepositoryAnalysis } from "@/types";
import type { DirectMetricKey } from "./intent-classifier";

function resolveDirectMetric(
  metricKey: DirectMetricKey,
  analysis: RepositoryAnalysis,
  health: HealthScore,
): string {
  const repo = analysis.repository;
  const name = repo.full_name;
  const availableMetrics = health.metrics.filter((m) => m.score !== null);
  const missingMetrics = health.metrics.filter((m) => m.score === null);

  switch (metricKey) {
    case "health_score":
      if (health.score === null) {
        return `**${name}** does not have enough available signals to compute a health score (${health.coverage}% coverage).`;
      }
      if (health.coverage < 50) {
        return `The health score for **${name}** is **${health.score}/100**, but only **${health.coverage}%** of weighted metrics are available (${availableMetrics.length} of ${health.metrics.length} signals). There is insufficient evidence to make a reliable overall assessment.`;
      }
      return `**${name}**'s health score is **${health.score}/100**, based on **${availableMetrics.length} of ${health.metrics.length}** available signals (**${health.coverage}%** coverage).`;

    case "coverage":
      return `**${name}** has **${health.coverage}%** metric coverage (**${availableMetrics.length} of ${health.metrics.length}** weighted signals available).${
        missingMetrics.length > 0
          ? ` Missing: ${missingMetrics.map((m) => m.label).join(", ")}.`
          : ""
      }`;

    case "stars":
      return `**${name}** has **${formatNumber(repo.stargazers_count)}** stars (${repo.stargazers_count.toLocaleString()}).`;

    case "forks":
      return `**${name}** has **${formatNumber(repo.forks_count)}** forks (${repo.forks_count.toLocaleString()}).`;

    case "watchers":
      return typeof repo.subscribers_count === "number"
        ? `**${name}** has **${formatNumber(repo.subscribers_count)}** watchers (${repo.subscribers_count.toLocaleString()} subscribers).`
        : `Subscriber/watcher count is unavailable in the current report for **${name}**.`;

    case "language":
      return repo.language
        ? `**${name}**'s primary language is **${repo.language}**.`
        : `No primary programming language is listed for **${name}**.`;

    case "license":
      return repo.license
        ? `**${name}** is licensed under **${repo.license.spdx_id ?? repo.license.name}**.`
        : `No license metadata is available for **${name}**.`;

    case "created_at":
      return `**${name}** was created on **${formatDate(repo.created_at)}**.`;

    case "commits": {
      if (analysis.activity.coverage === "pending") {
        return `Weekly commit statistics for **${name}** are still being prepared by GitHub (HTTP 202 pending).`;
      }
      if (analysis.activity.coverage === "rate_limited") {
        return `Weekly commit statistics for **${name}** were rate-limited by GitHub.`;
      }
      if (analysis.activity.weekly.length === 0) {
        return `Weekly commit activity is unavailable for **${name}** (${analysis.activity.coverage}).`;
      }
      const commits12w = analysis.activity.weekly.slice(-12).reduce((sum, w) => sum + w.total, 0);
      return `**${name}** recorded **${commits12w.toLocaleString()}** commits over the last 12 weeks (${analysis.activity.weekly.length} weeks available).`;
    }

    case "contributors_count":
      return `The current sample includes **${analysis.contributors.totalSampled}** contributors for **${name}** (top-100 API sample).`;

    case "top_contributors": {
      if (analysis.contributors.top.length === 0) {
        return `No contributor breakdown is available for **${name}**.`;
      }
      const top3 = analysis.contributors.top
        .slice(0, 3)
        .map((c, idx) => `${idx + 1}. **${c.login}** (${c.contributions.toLocaleString()})`)
        .join("\n");
      return `Top sampled contributors for **${name}**:\n${top3}`;
    }

    case "bus_factor": {
      const bf = analysis.contributors.busFactor50;
      const topShare = analysis.contributors.topSharePct;
      if (bf === null || bf === undefined) {
        return `Contributor concentration (bus factor) is unavailable for **${name}**.`;
      }
      return `**${bf}** ${bf === 1 ? "author accounts" : "authors account"} for **50%** of sampled contributions in **${name}**${
        topShare !== null && topShare !== undefined ? ` (top author share: **${topShare}%**)` : ""
      }.`;
    }

    case "issue_response": {
      const med = analysis.issues.medianFirstResponseHours;
      if (med === null) {
        return `Median first response time is unavailable for **${name}** (${analysis.issues.responseOutcomes.incomplete} sampled issues had incomplete comment coverage).`;
      }
      return `The median first response for **${name}** is **${formatDuration(med)}**, based on **${analysis.issues.responses}** observed replies (${analysis.issues.sampled} issues sampled).`;
    }

    case "issue_resolution": {
      const medClose = analysis.issues.medianClosingDays;
      const resMetric = health.metrics.find((m) => m.key === "issueResolution");
      if (medClose === null && (resMetric?.score === null || resMetric === undefined)) {
        return `Issue resolution time is unavailable for **${name}** in the current sample.`;
      }
      return [
        medClose !== null ? `Median time to close is **${medClose.toFixed(1)} days**` : null,
        resMetric?.score !== null && resMetric !== undefined
          ? `Issue resolution scores **${resMetric.score}/100**`
          : null,
      ]
        .filter(Boolean)
        .join(" · ") + ".";
    }

    case "pr_merge": {
      const mergeHrs = analysis.pulls.medianMergeHours;
      const rate = analysis.pulls.mergeRatePct;
      if (mergeHrs == null && rate == null) {
        return `Pull request merge metrics are unavailable for **${name}** in the current sample.`;
      }
      return `For **${name}** (${analysis.pulls.sampled} PRs sampled): median merge time is **${
        mergeHrs == null ? "—" : formatDuration(mergeHrs)
      }**, and **${rate == null ? "—" : `${rate}%`}** of closed PRs were merged.`;
    }

    case "releases_count": {
      if (analysis.releases.coverage === "unavailable") {
        return `Release history is unavailable from GitHub right now for **${name}**.`;
      }
      const total12m = analysis.releases.monthly.reduce((sum, m) => sum + m.count, 0);
      return `**${name}** published **${total12m}** releases in the last 12 months (${analysis.releases.totalSampled} sampled).`;
    }

    case "latest_release":
      return analysis.releases.latest
        ? `The latest release for **${name}** is **${analysis.releases.latest.name || analysis.releases.latest.tag_name}** (\`${analysis.releases.latest.tag_name}\`), published ${formatDate(analysis.releases.latest.published_at)}.`
        : `No published releases are available in the sample for **${name}**.`;

    case "release_cadence": {
      const stableDates = analysis.releases.items
        .filter((r) => !r.draft && !r.prerelease && r.published_at)
        .map((r) => new Date(r.published_at as string).getTime())
        .sort((a, b) => a - b);
      if (stableDates.length < 2) {
        return `Not enough stable releases in the sample to calculate release cadence for **${name}**.`;
      }
      const avgDays = Math.round(
        (stableDates[stableDates.length - 1] - stableDates[0]) /
          (stableDates.length - 1) /
          86_400_000,
      );
      return `The average interval between stable releases for **${name}** is **${avgDays} days** (across ${stableDates.length} stable releases).`;
    }

    case "available_metrics":
      return availableMetrics.length > 0
        ? `Available signals for **${name}** (${health.coverage}% coverage):\n${availableMetrics
            .map((m) => `• **${m.label}**: ${m.score}/100`)
            .join("\n")}`
        : `No weighted health signals are currently available for **${name}**.`;

    case "missing_metrics":
      return missingMetrics.length > 0
        ? `Missing signals for **${name}**:\n${missingMetrics
            .map((m) => `• **${m.label}**: ${m.explanation}`)
            .join("\n")}`
        : `No weighted health signals are missing for **${name}** — all **${health.metrics.length}** signals are available (**${health.coverage}%** coverage).`;

    case "zero_score_meaning":
      return `A **0/100** score in Pulse is a **measured low value**, not missing data. Unavailable signals are marked \`null\` (\`—\`) and excluded from coverage, whereas \`0\` means the metric was measured and scored at the bottom of the scale.`;
  }
}

export function resolveReportResponse(
  question: string,
  metricKey: DirectMetricKey | undefined,
  analysis: RepositoryAnalysis,
  health: HealthScore,
): string {
  if (metricKey) {
    return resolveDirectMetric(metricKey, analysis, health);
  }

  const q = question.toLowerCase();
  const name = analysis.repository.full_name;
  const available = health.metrics.filter((m) => m.score !== null);
  const weak = available.filter((m) => (m.score ?? 100) < 50).sort((a, b) => (a.score ?? 0) - (b.score ?? 0));
  const strong = available.filter((m) => (m.score ?? 0) >= 75);

  // Compare issue response and PR merge time
  if (/\bcompare\b/.test(q) && /\bissue\b/.test(q) && /\b(pr|pull)\b/.test(q)) {
    const issueMed =
      analysis.issues.medianFirstResponseHours == null
        ? "unavailable"
        : formatDuration(analysis.issues.medianFirstResponseHours);
    const prMed =
      analysis.pulls.medianMergeHours == null
        ? "unavailable"
        : formatDuration(analysis.pulls.medianMergeHours);
    return `For **${name}**:\n• **Median issue first response:** ${issueMed} (${analysis.issues.responses} observed replies)\n• **Median PR merge time:** ${prMed} (${analysis.pulls.sampled} PRs sampled)`;
  }

  // Why is the score low / what affects the score / how to improve
  if (/\b(why|low|affect|affects|improve|bottleneck|score\s+breakdown)\b/.test(q)) {
    if (health.score === null) {
      return `**${name}** has insufficient data to compute a health score (${health.coverage}% coverage).`;
    }
    const lines = [
      health.coverage < 50
        ? `The health score for **${name}** is **${health.score}/100**, but only **${health.coverage}%** of weighted metrics are available. There is insufficient evidence for a reliable overall assessment.`
        : `**${name}** scores **${health.score}/100** (${health.coverage}% coverage).`,
    ];
    if (weak.length > 0) {
      lines.push(
        `\nPrimary drag:\n${weak.map((m) => `• **${m.label}**: ${m.score}/100`).join("\n")}`,
      );
    }
    if (analysis.issues.medianFirstResponseHours != null && weak.some((m) => m.key === "responsiveness")) {
      lines.push(`• **Median first response:** ${formatDuration(analysis.issues.medianFirstResponseHours)}`);
    }
    if (strong.length > 0) {
      lines.push(`\nStrongest areas: ${strong.map((m) => `${m.label} (${m.score}/100)`).join(", ")}.`);
    }
    return lines.join("\n");
  }

  // Repository summary fallback
  const commits12w =
    analysis.activity.weekly.length > 0
      ? analysis.activity.weekly.slice(-12).reduce((sum, w) => sum + w.total, 0)
      : null;

  return [
    `**${name}** — ${health.score === null ? "Insufficient data for score" : `**${health.score}/100** health score`} (${health.coverage}% coverage).`,
    `• **Commits (12w):** ${commits12w === null ? "Unavailable" : commits12w.toLocaleString()}`,
    `• **Issue first response:** ${
      analysis.issues.medianFirstResponseHours == null
        ? "Unavailable"
        : `${formatDuration(analysis.issues.medianFirstResponseHours)} (${analysis.issues.responses} observed replies)`
    }`,
    `• **Contributors:** ${analysis.contributors.totalSampled} sampled${
      analysis.contributors.busFactor50 != null ? ` · bus factor ${analysis.contributors.busFactor50}` : ""
    }`,
    `• **Latest release:** ${analysis.releases.latest?.tag_name ?? "None in sample"}`,
  ].join("\n");
}
