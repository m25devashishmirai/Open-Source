import { formatDuration } from "@/components/dashboard/formatters";
import type { HealthScore, RepositoryAnalysis, RepositoryArchitecture } from "@/types";
import type { ConversationTurn } from "./conversation";

export type DecisionType =
  | "contribution"
  | "contribution_risks"
  | "beginner"
  | "learning"
  | "production"
  | "sustainability"
  | "architecture"
  | "general_verdict";

export type DecisionVerdict =
  | "YES"
  | "NO"
  | "CONDITIONAL"
  | "INSUFFICIENT EVIDENCE";

export function detectDecisionType(q: string): DecisionType | undefined {
  if (
    /\b(biggest\s+risk\w*|contribution\s+risk\w*|risk\w*\s+for\s+a?\s*(first[\s-]*time\s+)?contributor\w*|what\s+could\s+go\s+wrong|biggest\s+weakness\w*|weakness\w*)\b/.test(
      q,
    )
  ) {
    return "contribution_risks";
  }
  if (
    /\b(beginner[\s-]*friendly|good\s+first|newcomer\w*|easy\s+to\s+(start|contribute)|first\s+open[\s-]*source|what\s+should\s+i\s+contribute\s+first|where\s+to\s+start)\b/.test(
      q,
    )
  ) {
    return "beginner";
  }
  if (/\b(should\s+i\s+learn|worth\s+learning|recommend\s+learning|learn\s+this\s+(framework|library|tool|project))\b/.test(q)) {
    return "learning";
  }
  if (
    /\b(worth\s+contribut\w*|should\s+i\s+contribut\w*|good\s+(?:repo|repository|project)\s+to\s+contribut\w*|good\s+open[\s-]*source)\b/.test(
      q,
    )
  ) {
    return "contribution";
  }
  if (
    /\b(production[\s-]*ready|use\s+(it|this)\s+in\s+(my\s+)?(project|production)|should\s+i\s+use\s+this|safe\s+to\s+adopt|suitable\s+for\s+production|choose\s+this\s+over)\b/.test(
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
  if (/\b(architecture|module\s+structure|how\s+are\s+files\s+connected|dependency\s+graph)\b/.test(q)) {
    return "architecture";
  }
  if (
    /\b(would\s+you\s+recommend|do\s+you\s+recommend|final\s+verdict|give\s+me\s+a\s+verdict|overall\s+verdict)\b/.test(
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
  if (/\bconditional\b/i.test(sample) || /\*\*mixed\b|\bwith\s+(caveats|reservations)\b/i.test(sample)) {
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
  architecture?: RepositoryArchitecture | null,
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

  if (decisionType === "architecture") {
    if (!architecture || architecture.nodes.length === 0) {
      return `Architecture analysis for **${name}** has not been loaded yet. Open the **Architecture** tab in the workspace to inspect module layers, dependencies, and directory structure, then ask again.`;
    }
    const topLayers = architecture.nodes
      .slice(0, 4)
      .map((n) => `${n.label} (${n.fileCount} files)`)
      .join(", ");
    return `**${name}** is organized into **${architecture.nodes.length}** architectural layers across **${architecture.totalFiles}** sampled files: ${topLayers}.`;
  }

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

  if (decisionType === "contribution_risks") {
    const risks: string[] = [];
    if (medianResp !== null && medianResp > 72) {
      risks.push(
        `Slow maintainer feedback: median first response is **${formatDuration(medianResp)}** (${analysis.issues.responses} observed replies), so PRs or questions may wait.`,
      );
    } else if (medianResp === null) {
      risks.push(`Issue first-response timing is unavailable in the sampled window, making maintainer responsiveness uncertain.`);
    }
    if (busFactor !== null && busFactor <= 2) {
      risks.push(
        `High contributor concentration: bus factor is **${busFactor}**${
          analysis.contributors.topSharePct != null ? ` (top author accounts for **${analysis.contributors.topSharePct}%** of sampled commits)` : ""
        }.`,
      );
    }
    if (starterCount === 0) {
      risks.push(`No open issues labeled \`good first issue\` or \`help wanted\` were found in the recent ${analysis.issues.sampled}-issue sample.`);
    }
    if (missingMetrics.length > 0) {
      risks.push(`Incomplete signal coverage (${health.coverage}%): missing ${missingMetrics.map((m) => m.label.toLowerCase()).join(", ")}.`);
    }
    if (risks.length === 0) {
      risks.push(
        `Even with strong activity (**${commits12w ?? 0}** commits in 12 weeks) and a **${health.score}/100** score, median PR merge time is **${
          medianMerge !== null ? formatDuration(medianMerge) : "unavailable"
        }** and large codebases often have strict review standards.`,
      );
    }
    return risks.slice(0, 2).join(" ");
  }

  if (decisionType === "learning") {
    const active = (commits12w ?? 0) >= 6 && health.score >= 60;
    const verdict: DecisionVerdict = active ? "YES" : (commits12w ?? 0) === 0 ? "NO" : "CONDITIONAL";
    const headline =
      verdict === "YES"
        ? `**Yes, ${name} is an active project worth learning from.**`
        : verdict === "NO"
          ? `**No, ${name} shows stalled recent activity and may be less useful to invest learning time in.**`
          : `**Conditionally — ${name} has useful signals, though recent momentum or coverage is mixed.**`;

    const notes = [
      `Primary language is **${analysis.repository.language ?? "unspecified"}** with **${analysis.repository.stargazers_count.toLocaleString()}** stars.`,
      commits12w !== null
        ? `**${commits12w.toLocaleString()}** commits in the last 12 weeks (${contributorCount} contributors sampled).`
        : `Commit activity is ${analysis.activity.coverage}.`,
      `Note: repository health metrics reflect maintenance momentum, not tutorial quality or job-market demand.`,
    ];
    return [
      headline,
      notes.map((n) => `- ${n}`).join("\n"),
      verdictFooter(
        verdict,
        verdict === "YES"
          ? "active codebase with strong community adoption"
          : verdict === "NO"
            ? "low recent development activity"
            : "evaluate documentation and ecosystem fit first",
      ),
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

/**
 * Resolves follow-up questions ("Why?", "What should I do next?", "What about beginners?", etc.)
 * using the preceding conversation turns when Gemini is unavailable.
 */
export function buildContextualFollowUpFallback(
  question: string,
  recentTurns: ReadonlyArray<ConversationTurn>,
  analysis: RepositoryAnalysis,
  health: HealthScore,
  architecture?: RepositoryArchitecture | null,
): string {
  const q = question.toLowerCase();
  const prevUser = [...recentTurns].reverse().find((t) => t.role === "user")?.text.toLowerCase() ?? "";
  const prevAssistant = [...recentTurns].reverse().find((t) => t.role === "assistant")?.text ?? "";
  const name = analysis.repository.full_name;
  const commits12w =
    analysis.activity.weekly.length > 0
      ? analysis.activity.weekly.slice(-12).reduce((sum, w) => sum + w.total, 0)
      : null;
  const busFactor = analysis.contributors.busFactor50 ?? null;
  const medianResp = analysis.issues.medianFirstResponseHours;

  if (/\bbeginner\b/.test(q)) {
    return buildDeterministicRecommendation("beginner", analysis, health, architecture);
  }
  if (/\bfinal\s+verdict\b/.test(q)) {
    const inferredType = detectDecisionType(prevUser) ?? "general_verdict";
    return buildDeterministicRecommendation(inferredType, analysis, health, architecture);
  }
  if (/\bwhat\s+should\s+i\s+do\s+next\b/.test(q)) {
    const starter = analysis.issues.starterIssues?.[0];
    return starter
      ? `For **${name}**, start by inspecting **#${starter.number}** (${starter.title}) and reviewing recent merged pull requests to match the project's contribution guidelines.`
      : `For **${name}**, inspect open issues with clear reproduction steps or recent pull requests in the Issues tab before opening a PR.`;
  }

  // Contextual "Why?" / "Why not?" / "Explain further" / "Are you sure?"
  if (/\b(contribut|worth|learn|production|dying|sustainable)\b/.test(prevUser) || /\b(worth\s+contributing|recommend\s+contributing)\b/i.test(prevAssistant)) {
    const parts: string[] = [];
    if (commits12w !== null) {
      parts.push(`**${commits12w.toLocaleString()}** commits in the last 12 weeks`);
    }
    if (busFactor !== null) {
      parts.push(`a bus factor of **${busFactor}** across **${analysis.contributors.totalSampled}** sampled contributors`);
    }
    if (medianResp !== null) {
      parts.push(`a median issue first-response time of **${formatDuration(medianResp)}** (${analysis.issues.responses} replies)`);
    }
    if (health.score !== null) {
      parts.push(`an overall health score of **${health.score}/100** (${health.coverage}% coverage)`);
    }
    return `That recommendation for **${name}** is based on ${parts.join(", ")}.`;
  }

  return buildDeterministicRecommendation(
    detectDecisionType(prevUser) ?? "contribution_risks",
    analysis,
    health,
    architecture,
  );
}
