import { formatDuration } from "@/components/dashboard/formatters";
import type { HealthScore, RepositoryAnalysis } from "@/types";

export type DecisionType =
  | "contribution"
  | "beginner"
  | "production"
  | "sustainability"
  | "general_verdict";

export type DecisionVerdict =
  | "YES"
  | "NO"
  | "CONDITIONAL"
  | "INSUFFICIENT EVIDENCE";

export function detectDecisionType(q: string): DecisionType | undefined {
  if (
    /\b(beginner[\s-]*friendly|good\s+first|newcomer|easy\s+to\s+(start|contribute)|first\s+open[\s-]*source|what\s+should\s+i\s+contribute\s+first|where\s+to\s+start)\b/.test(
      q,
    )
  ) {
    return "beginner";
  }
  if (
    /\b(worth\s+contribut\w*|should\s+i\s+contribut\w*|good\s+(?:repo|repository|project)\s+to\s+contribut\w*|good\s+open[\s-]*source|should\s+i\s+learn)\b/.test(
      q,
    )
  ) {
    return "contribution";
  }
  if (
    /\b(production[\s-]*ready|use\s+(it|this)\s+in\s+(my\s+)?(project|production)|safe\s+to\s+adopt|suitable\s+for\s+production|choose\s+this\s+over)\b/.test(
      q,
    )
  ) {
    return "production";
  }
  if (
    /\b(dying|dead|abandoned|actively\s+maintained|sustainable|sustainability|still\s+alive|still\s+maintained)\b/.test(
      q,
    )
  ) {
    return "sustainability";
  }
  if (
    /\b(would\s+you\s+recommend|do\s+you\s+recommend|final\s+verdict|give\s+me\s+a\s+verdict|overall\s+verdict|biggest\s+weakness(es)?|biggest\s+risks?)\b/.test(
      q,
    )
  ) {
    return "general_verdict";
  }
  return undefined;
}

export function extractVerdictBadge(text: string): DecisionVerdict | undefined {
  const head = text.slice(0, 320);
  const tail = text.slice(-220);
  const sample = `${head}\n${tail}`;
  if (/\binsufficient\s+evidence\b/i.test(sample)) return "INSUFFICIENT EVIDENCE";
  if (/\bconditional\b/i.test(sample) || /\*\*mixed\b|\bwith\s+caveats\b/i.test(sample)) {
    return "CONDITIONAL";
  }
  if (/^\s*\*{0,2}yes\b|\bfinal\s+verdict\s*[—:-]\s*yes\b/im.test(sample)) return "YES";
  if (/^\s*\*{0,2}no\b|\bfinal\s+verdict\s*[—:-]\s*no\b/im.test(sample)) return "NO";
  return undefined;
}

function verdictFooter(verdict: DecisionVerdict, label: string): string {
  return `**Final verdict — ${verdict === "INSUFFICIENT EVIDENCE" ? "Insufficient evidence" : verdict === "CONDITIONAL" ? "Conditional" : verdict === "YES" ? "Yes" : "No"}, ${label}.**`;
}

export function buildDeterministicRecommendation(
  decisionType: DecisionType,
  analysis: RepositoryAnalysis,
  health: HealthScore,
): string {
  const name = analysis.repository.full_name;
  const availableMetrics = health.metrics.filter((m) => m.score !== null);
  const missingMetrics = health.metrics.filter((m) => m.score === null);

  const commits12w =
    analysis.activity.weekly.length > 0
      ? analysis.activity.weekly.slice(-12).reduce((sum, w) => sum + w.total, 0)
      : null;
  const busFactor = analysis.contributors.busFactor50 ?? null;
  const contributorCount = analysis.contributors.totalSampled;
  const medianResp = analysis.issues.medianFirstResponseHours;
  const medianMerge = analysis.pulls.medianMergeHours ?? null;
  const starterCount = analysis.issues.starterIssues?.length ?? 0;
  const releases12m =
    analysis.releases.coverage === "unavailable"
      ? null
      : analysis.releases.monthly.reduce((sum, m) => sum + m.count, 0);

  // Insufficient evidence guard
  if (health.score === null || health.coverage < 50) {
    const missingList = missingMetrics.length
      ? missingMetrics.map((m) => m.label).join(", ")
      : "core activity, responsiveness, and release signals";
    return [
      `**Insufficient evidence to give a confident recommendation for ${name}.**`,
      `Only **${health.coverage}%** of weighted signals (${availableMetrics.length} of ${health.metrics.length}) are currently available${
        health.score !== null ? ` (provisional score: **${health.score}/100**)` : ""
      }.`,
      `**Missing or unavailable signals**`,
      `- ${missingList}`,
      `**Next step**`,
      `Check the repository's recent GitHub issues and commit log directly before committing time or adopting it.`,
      verdictFooter("INSUFFICIENT EVIDENCE", "more repository signals are needed"),
    ].join("\n\n");
  }

  if (decisionType === "beginner") {
    const responsiveOk = medianResp !== null && medianResp <= 72;
    const hasStarters = starterCount > 0;
    const verdict: DecisionVerdict =
      hasStarters && responsiveOk ? "YES" : hasStarters || responsiveOk ? "CONDITIONAL" : "NO";

    const headline =
      verdict === "YES"
        ? `**Yes, ${name} looks approachable for first-time contributors.**`
        : verdict === "CONDITIONAL"
          ? `**${name} is conditionally beginner-friendly, with a few hurdles to expect.**`
          : `**No, ${name} is not ideal for a first-time open-source contribution right now.**`;

    const evidence: string[] = [
      starterCount > 0
        ? `${starterCount} open issue${starterCount === 1 ? "" : "s"} labeled \`good first issue\` or \`help wanted\` in the recent sample.`
        : `0 open issues labeled \`good first issue\` or \`help wanted\` in the recent ${analysis.issues.sampled}-issue sample.`,
      medianResp !== null
        ? `Median first human response is **${formatDuration(medianResp)}** (${analysis.issues.responses} observed replies).`
        : `Issue first-response timing is unavailable in the current sample.`,
      `Top-100 sample includes **${contributorCount}** contributors${
        busFactor !== null ? ` (bus factor: **${busFactor}**)` : ""
      }.`,
    ];

    const startTip =
      starterCount > 0 && analysis.issues.starterIssues?.[0]
        ? `Start by reviewing **#${analysis.issues.starterIssues[0].number}** (${analysis.issues.starterIssues[0].title}) or other labeled opportunities in the Issues tab.`
        : `Look for small documentation fixes, test additions, or reproducible bug reports before tackling core changes.`;

    return [
      headline,
      `**What the signals show**\n${evidence.map((e) => `- ${e}`).join("\n")}`,
      `**Where to start**\n${startTip}`,
      verdictFooter(
        verdict,
        verdict === "YES"
          ? "beginner-friendly signals are present"
          : verdict === "CONDITIONAL"
            ? "start with scoped docs or labeled issues"
            : "limited starter guidance or slow feedback",
      ),
    ].join("\n\n");
  }

  if (decisionType === "production") {
    const activeOk = (commits12w ?? 0) > 0 && (releases12m ?? 0) > 0;
    const verdict: DecisionVerdict =
      health.score >= 70 && activeOk && (busFactor ?? 2) > 1
        ? "CONDITIONAL"
        : commits12w === 0
          ? "NO"
          : "CONDITIONAL";

    const headline =
      verdict === "NO"
        ? `**No, I would pause before adopting ${name} in production.**`
        : `**Conditionally — ${name} shows active maintenance, but metrics alone cannot establish production readiness.**`;

    const reasons: string[] = [
      `Health score is **${health.score}/100** across **${health.coverage}%** weighted coverage.`,
      commits12w !== null
        ? `**${commits12w.toLocaleString()}** commits in the last 12 weeks.`
        : `Commit activity is ${analysis.activity.coverage}.`,
      releases12m !== null
        ? `**${releases12m}** releases in the last 12 months${
            analysis.releases.latest ? ` (latest stable: \`${analysis.releases.latest.tag_name}\`)` : ""
          }.`
        : `Release cadence is unavailable.`,
      busFactor !== null
        ? `Bus factor is **${busFactor}** across the top-100 contributor sample.`
        : `Contributor concentration is unavailable.`,
    ];

    return [
      headline,
      `**Maintenance & release signals**\n${reasons.map((r) => `- ${r}`).join("\n")}`,
      `**Important limitation**\nRepository activity metrics cannot verify security posture, runtime stability, breaking-change policies, or compatibility with your stack.`,
      `**Next step**\nAudit the latest release changelog, open security advisories, and compatibility notes before adopting.`,
      verdictFooter(
        verdict,
        verdict === "NO"
          ? "recent maintenance signals are weak"
          : "verify security and compatibility before production use",
      ),
    ].join("\n\n");
  }

  if (decisionType === "sustainability") {
    const activeCommits = commits12w !== null && commits12w >= 6;
    const distributed = busFactor === null || busFactor >= 3;
    const verdict: DecisionVerdict =
      activeCommits && distributed ? "YES" : (commits12w ?? 0) === 0 ? "NO" : "CONDITIONAL";

    const headline =
      verdict === "YES"
        ? `**No, ${name} is not dying — it shows active, distributed development.**`
        : verdict === "NO"
          ? `**Yes, ${name} shows signs of stalled recent activity.**`
          : `**${name} is still maintained, though sustainability has concentration or cadence risks.**`;

    const bullets = [
      commits12w !== null
        ? `**${commits12w.toLocaleString()}** commits recorded over the last 12 weeks.`
        : `Commit activity is currently ${analysis.activity.coverage}.`,
      busFactor !== null
        ? `**${busFactor}** ${busFactor === 1 ? "contributor accounts" : "contributors account"} for 50% of sampled commits${
            analysis.contributors.topSharePct != null ? ` (top author share: **${analysis.contributors.topSharePct}%**)` : ""
          }.`
        : `Bus factor is unavailable.`,
      releases12m !== null
        ? `**${releases12m}** releases in the last 12 months.`
        : `Release history is unavailable.`,
    ];

    return [
      headline,
      `**Activity & bus factor**\n${bullets.map((b) => `- ${b}`).join("\n")}`,
      verdictFooter(
        verdict,
        verdict === "YES"
          ? "actively maintained with distributed contributors"
          : verdict === "NO"
            ? "minimal or stalled recent activity"
            : "maintained with concentration or cadence caveats",
      ),
    ].join("\n\n");
  }

  // Contribution & general verdict
  const strongActivity = health.score >= 70 && (commits12w ?? 0) > 0;
  const slowResponses = medianResp !== null && medianResp > 72;
  const verdict: DecisionVerdict =
    strongActivity && !slowResponses
      ? "YES"
      : health.score >= 45 && (commits12w ?? 0) > 0
        ? "CONDITIONAL"
        : "NO";

  const headline =
    verdict === "YES"
      ? `**Yes, I would recommend contributing to ${name}.**`
      : verdict === "CONDITIONAL"
        ? `**Yes, with caveats — ${name} is active, though maintainer feedback may take time.**`
        : `**No, ${name} shows weak recent activity or responsiveness for new contributors.**`;

  const positives: string[] = [
    `Health score of **${health.score}/100** with **${health.coverage}%** coverage.`,
    commits12w !== null
      ? `**${commits12w.toLocaleString()}** commits over the past 12 weeks.`
      : `Commit activity is ${analysis.activity.coverage}.`,
    busFactor !== null
      ? `A bus factor of **${busFactor}** across **${contributorCount}** sampled contributors.`
      : `**${contributorCount}** contributors in the top-100 sample.`,
  ];
  if (medianMerge !== null) {
    positives.push(`Median PR merge time is **${formatDuration(medianMerge)}** (${analysis.pulls.sampled} PRs sampled).`);
  }

  const caveats: string[] = [];
  if (medianResp !== null) {
    caveats.push(
      `The median first-response time is **${formatDuration(medianResp)}**, based on **${analysis.issues.responses}** observed replies.`,
    );
  } else {
    caveats.push(`Issue first-response timing is unavailable in the current sample.`);
  }
  if (busFactor === 1) {
    caveats.push(`Contributions are concentrated around a single primary author in the top-100 sample.`);
  }

  const nextStep =
    starterCount > 0 && analysis.issues.starterIssues?.[0]
      ? `Check **#${analysis.issues.starterIssues[0].number}** (${analysis.issues.starterIssues[0].title}) or other labeled starter issues, and inspect PR conventions before opening a branch.`
      : `Look for open bugs with clear reproduction steps, documentation updates, or test improvements.`;

  return [
    headline,
    `**Why it stands out**\n${positives.map((p) => `- ${p}`).join("\n")}`,
    `**Things to consider**\n${caveats.join(" ")}`,
    `**Where to start**\n${nextStep}`,
    verdictFooter(
      verdict,
      verdict === "YES"
        ? "worth contributing to"
        : verdict === "CONDITIONAL"
          ? "active codebase with response caveats"
          : "limited recent activity or responsiveness",
    ),
  ].join("\n\n");
}
