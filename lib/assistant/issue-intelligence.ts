import { getSessionGitHubToken } from "@/components/dashboard/formatters";
import type {
  IssueComment,
  IssueCommentsResponse,
  IssueDetail,
  IssueSourceContext,
  IssueSummary,
  RepositoryArchitecture,
} from "@/types";
import type { IssueSolverIntent } from "./intent-classifier";

export interface IssueDiscoverySpec {
  limit: number;
  state: "open" | "closed" | "all";
  sort: "created" | "updated" | "comments";
  direction: "desc" | "asc";
  labels: string[];
  assignment: "all" | "assigned" | "unassigned";
  q: string;
  zeroComments: boolean;
  staleMonths: number | null;
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
};

export function isIssueDiscoveryQuestion(raw: string): boolean {
  const q = raw.toLowerCase();
  if (/\b(how\s+many\s+issues|issue\s+response|issue\s+resolution|first\s+response)\b/.test(q)) {
    return false;
  }
  return /\b(find|show|which|what|list|recommend|suggest)\b[\s\S]*\bissues?\b|\b(beginner[\s-]*friendly\s+issues|unassigned\s+bugs|documentation\s+issues|help\s+wanted\s+issues|issues?\s+should\s+i\s+(work\s+on|contribute)|issues?\s+related\s+to|issues?\s+have\s+no\s+comments)\b/i.test(
    q,
  );
}

export function parseIssueDiscoverySpec(raw: string): IssueDiscoverySpec {
  const q = raw.toLowerCase();
  let limit = 5;
  const numMatch = /\b(\d+|one|two|three|four|five|six|seven|eight)\b/.exec(q);
  if (numMatch) {
    const parsed = WORD_NUMBERS[numMatch[1]] ?? Number(numMatch[1]);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 10) {
      limit = parsed;
    }
  }

  const labels: string[] = [];
  if (/\b(beginner[\s-]*friendly|good\s+first)\b/.test(q)) labels.push("good first issue");
  if (/\bhelp\s+wanted\b/.test(q)) labels.push("help wanted");
  if (/\bbugs?\b/.test(q)) labels.push("bug");
  if (/\bdocs?\b|\bdocumentation\b/.test(q)) labels.push("documentation");

  const assignment: "all" | "assigned" | "unassigned" = /\bunassigned\b/.test(q)
    ? "unassigned"
    : /\bassigned\b/.test(q)
      ? "assigned"
      : "all";

  const zeroComments = /\bno\s+comments\b|\bzero\s+comments\b|\buncommented\b/.test(q);
  const staleMatch = /\b(\d+|six|twelve)\s+months?\b/.exec(q);
  const staleMonths = staleMatch
    ? staleMatch[1] === "six"
      ? 6
      : staleMatch[1] === "twelve"
        ? 12
        : Number(staleMatch[1]) || 6
    : null;

  let sort: "created" | "updated" | "comments" = "created";
  let direction: "desc" | "asc" = "desc";
  if (/\brecently\s+updated\b/.test(q)) {
    sort = "updated";
    direction = "desc";
  } else if (staleMonths !== null) {
    sort = "created";
    direction = "asc";
  }

  let topicQuery = "";
  const relatedMatch = /\brelated\s+to\s+([a-z0-9._+-]+)/i.exec(raw);
  if (relatedMatch?.[1]) {
    topicQuery = relatedMatch[1];
  } else if (/\baccessibility\b|\ba11y\b/i.test(q)) {
    topicQuery = "accessibility";
  } else if (/\bfrontend\b/i.test(q)) {
    topicQuery = "frontend";
  } else if (/\btypescript\b/i.test(q)) {
    topicQuery = "TypeScript";
  }

  return {
    limit,
    state: "open",
    sort,
    direction,
    labels,
    assignment,
    q: topicQuery,
    zeroComments,
    staleMonths,
  };
}

export async function fetchIssueCandidates(
  repository: string,
  spec: IssueDiscoverySpec,
  signal: AbortSignal,
): Promise<{ items: IssueSummary[]; scopeNote: string; noExactMatch?: boolean }> {
  if (typeof fetch !== "function" || typeof window === "undefined") {
    return { items: [], scopeNote: "Browser fetch unavailable." };
  }

  const token = getSessionGitHubToken();
  const headers = token ? { "x-github-token": token } : undefined;
  const qs = new URLSearchParams({
    repo: repository,
    state: spec.state,
    sort: spec.sort,
    direction: spec.direction,
    page: "1",
    perPage: "25",
    assignment: spec.assignment,
  });
  if (spec.q) qs.set("q", spec.q);
  if (spec.labels.length > 0) qs.set("labels", spec.labels.join(","));

  const res = await fetch(`/api/issues?${qs.toString()}`, { headers, signal });
  if (!res.ok) {
    return { items: [], scopeNote: `GitHub issue search returned HTTP ${res.status}.` };
  }
  const data = (await res.json()) as {
    items: IssueSummary[];
    totalCount: number | null;
    searchLimited: boolean;
    issuesEnabled: boolean;
  };
  if (!data.issuesEnabled) {
    return { items: [], scopeNote: `Issues are disabled for ${repository}.` };
  }

  let filtered = data.items.filter((item) => item.state === "open");
  if (spec.zeroComments) {
    filtered = filtered.filter((item) => item.commentsCount === 0);
  }
  if (spec.staleMonths !== null) {
    const cutoff = Date.now() - spec.staleMonths * 30 * 24 * 60 * 60 * 1000;
    filtered = filtered.filter((item) => new Date(item.createdAt).getTime() <= cutoff);
  }

  if (filtered.length === 0) {
    return {
      items: [],
      noExactMatch: true,
      scopeNote: spec.labels.length
        ? `No open issues matched the exact filter (${spec.labels.join(", ")}${spec.q ? `, query "${spec.q}"` : ""}).`
        : `No open issues matched your exact criteria in ${repository}.`,
    };
  }

  const scopeNote =
    data.totalCount !== null
      ? `Sampled top ${Math.min(25, data.items.length)} of ${data.totalCount.toLocaleString()} matching open issues${data.searchLimited ? " (GitHub Search capped at 1,000)" : ""}.`
      : `Sampled ${data.items.length} recent open issues from ${repository}.`;

  return {
    items: filtered.slice(0, spec.limit),
    scopeNote,
  };
}

/**
 * Reorders candidates to match the exact order of #Number references displayed in the assistant response,
 * guaranteeing that ordinal follow-ups ("the second one") resolve the 2nd displayed issue.
 */
export function alignRecommendedOrder(
  responseText: string,
  candidates: ReadonlyArray<IssueSummary>,
): IssueSummary[] {
  if (candidates.length <= 1) return [...candidates];
  const byNumber = new Map(candidates.map((c) => [c.number, c]));
  const ordered: IssueSummary[] = [];
  const seen = new Set<number>();
  const re = /#(\d{1,7})\b/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(responseText)) !== null) {
    const num = Number(match[1]);
    const item = byNumber.get(num);
    if (item && !seen.has(num)) {
      seen.add(num);
      ordered.push(item);
    }
  }
  for (const c of candidates) {
    if (!seen.has(c.number)) ordered.push(c);
  }
  return ordered;
}

export function cleanIssueTemplate(rawBody: string): string {
  if (!rawBody) return "";
  return rawBody
    .replace(/\r\n/g, "\n")
    .replace(/<details>[\s\S]*?<\/details>/gi, "")
    .replace(/<\/?(summary|details|br|hr)\s*\/?>/gi, "\n")
    .replace(/^###\s*(What kind of issue is this\?|React version|Link to repro|How often does this bug happen\?|Is this a regression\?)\s*$/gim, "")
    .replace(/^\s*-\s*\[[ xX]\]\s+.*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function fetchIssueSourceContextClient(
  repository: string,
  detail: IssueDetail,
  comments: ReadonlyArray<IssueComment>,
  signal: AbortSignal,
): Promise<IssueSourceContext | null> {
  if (typeof fetch !== "function" || typeof window === "undefined") {
    return null;
  }
  try {
    const token = getSessionGitHubToken();
    const issueText = [
      detail.title,
      cleanIssueTemplate(detail.body).slice(0, 3000),
      ...comments.slice(0, 5).map((c) => c.body.slice(0, 300)),
    ].join("\n\n");
    const res = await fetch("/api/issues/source", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { "x-github-token": token } : {}),
      },
      body: JSON.stringify({
        repository,
        issueText,
        linkedPullNumbers: detail.linkedPulls.map((p) => p.number),
      }),
      signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as IssueSourceContext;
  } catch {
    return null;
  }
}

export async function fetchIssueDiscussionContext(
  repository: string,
  issueNumber: number,
  signal: AbortSignal,
): Promise<{ detail: IssueDetail | null; comments: IssueComment[] }> {
  if (typeof fetch !== "function" || typeof window === "undefined") {
    return { detail: null, comments: [] };
  }
  const token = getSessionGitHubToken();
  const headers = token ? { "x-github-token": token } : undefined;
  const [detailRes, commentsRes] = await Promise.all([
    fetch(`/api/issues/detail?repo=${encodeURIComponent(repository)}&number=${issueNumber}`, {
      headers,
      signal,
    }),
    fetch(
      `/api/issues/comments?repo=${encodeURIComponent(repository)}&number=${issueNumber}&page=1&perPage=15`,
      { headers, signal },
    ),
  ]);
  const detail = detailRes.ok ? ((await detailRes.json()) as IssueDetail) : null;
  const comments = commentsRes.ok
    ? ((await commentsRes.json()) as IssueCommentsResponse).items
    : [];
  return { detail, comments };
}

export function resolveOrdinalIssue(
  question: string,
  recommendedIssues: ReadonlyArray<IssueSummary>,
): IssueSummary | null {
  if (recommendedIssues.length === 0) return null;
  const q = question.toLowerCase();

  const directNum = /#(\d{1,7})\b/.exec(q);
  if (directNum) {
    const num = Number(directNum[1]);
    const matched = recommendedIssues.find((i) => i.number === num);
    if (matched) return matched;
  }

  const ordinals: Array<[RegExp, number]> = [
    [/\b(first|1st)\b/, 0],
    [/\b(second|2nd)\b/, 1],
    [/\b(third|3rd)\b/, 2],
    [/\b(fourth|4th)\b/, 3],
    [/\b(fifth|5th)\b/, 4],
    [/\blast\b/, recommendedIssues.length - 1],
  ];
  for (const [re, idx] of ordinals) {
    if (re.test(q) && recommendedIssues[idx]) {
      return recommendedIssues[idx];
    }
  }
  if (/\b(it|that\s+one|this\s+issue)\b/.test(q)) {
    return recommendedIssues[0];
  }
  return null;
}

export function formatIssueDiscoveryFallback(
  repository: string,
  items: ReadonlyArray<IssueSummary>,
  scopeNote: string,
): string {
  if (items.length === 0) {
    return `No matching open issues were found in **${repository}**. (${scopeNote})`;
  }

  const lines = items.slice(0, 5).map((issue) => {
    const labels = issue.labels.length
      ? issue.labels.slice(0, 3).map((l) => `\`${l.name}\``).join(", ")
      : "No labels";
    const assigned =
      issue.assignees.length > 0
        ? `Assigned to ${issue.assignees.map((a) => `@${a.login}`).join(", ")}`
        : "Unassigned (note: check comments/PRs before starting)";
    const link = `/dashboard/issues?repo=${encodeURIComponent(repository)}&issue=${issue.number}`;
    return [
      `**[#${issue.number} — ${issue.title}](${link})**`,
      `- **Status:** ${issue.state} · **Labels:** ${labels}`,
      `- **Assignment:** ${assigned} · **Comments:** ${issue.commentsCount}`,
      `- **First step:** Open the issue thread to confirm reproduction details and recent maintainer comments.`,
    ].join("\n");
  });

  const best = items[0];
  return [
    `Here are **${Math.min(5, items.length)}** matching open issues in **${repository}**:`,
    lines.join("\n\n"),
    `**Suggested starting issue:** **#${best.number}** (${best.title}).`,
    `*Scope: ${scopeNote}*`,
  ].join("\n\n");
}

export function buildIndividualIssueFallback(
  question: string,
  repository: string,
  detail: IssueDetail,
  comments: ReadonlyArray<IssueComment>,
  architecture?: RepositoryArchitecture | null,
  solverIntent?: IssueSolverIntent,
  sourceContext?: IssueSourceContext | null,
): string {
  const q = question.toLowerCase();
  const cleanedBody = cleanIssueTemplate(detail.body);
  const maintainerComments = comments.filter(
    (c) =>
      c.authorAssociation === "OWNER" ||
      c.authorAssociation === "MEMBER" ||
      c.authorAssociation === "COLLABORATOR",
  );

  if (solverIntent === "prepare_pr" || /\bprepare\s+(a\s+)?(pull\s+request|pr)\b/.test(q)) {
    const touched =
      sourceContext?.files.length
        ? sourceContext.files.map((f) => `- \`${f.path}\``).join("\n")
        : "- *(Add the modified file paths here)*";
    const testCmd = sourceContext?.testCommandHint ?? "Run the repository's test suite";
    return [
      `Here is a pull request description template for **#${detail.number}** in **${repository}**:`,
      "```markdown",
      `## Summary\nFixes #${detail.number} (${detail.title}).\n\n## Changes\n${touched}\n\n## Verification\n- Ran \`${testCmd}\``,
      "```",
    ].join("\n\n");
  }

  if (solverIntent === "how_to_run_tests") {
    return sourceContext?.testCommandHint
      ? `Based on the repository manifest at \`${sourceContext.commitSha.slice(0, 7)}\`, run: \`${sourceContext.testCommandHint}\`.`
      : `Inspect the root manifest (\`package.json\`, \`pyproject.toml\`, \`Cargo.toml\`, or \`go.mod\`) in **${repository}** to confirm the exact test command before running tests.`;
  }

  if (solverIntent === "find_relevant_files" || solverIntent === "explain_existing_code") {
    if (sourceContext && sourceContext.files.length > 0) {
      const fileList = sourceContext.files
        .map(
          (f) =>
            `- [\`${f.path}\`](${f.githubUrl}) (L${f.startLine}–L${f.endLine}, ${f.matchReason})`,
        )
        .join("\n");
      const first = sourceContext.files[0];
      return [
        `**Verified source files at \`${sourceContext.commitSha.slice(0, 7)}\`:**\n${fileList}`,
        `**Relevant excerpt from \`${first.path}\`:**\n\`\`\`${first.language}\n${first.snippet}\n\`\`\``,
      ].join("\n\n");
    }
    return `No exact source files were matched automatically for **#${detail.number}**. Open the Architecture tab or search the repository for symbols mentioned in the issue description.`;
  }

  if (solverIntent === "generate_fix" || solverIntent === "generate_tests" || solverIntent === "guide_implementation") {
    const fileLines =
      sourceContext && sourceContext.files.length > 0
        ? sourceContext.files
            .map((f) => `- [\`${f.path}\`](${f.githubUrl}) (L${f.startLine}–L${f.endLine})`)
            .join("\n")
        : `- Inspect files referenced in **#${detail.number}** directly in the repository.`;
    const testHint = sourceContext?.testCommandHint
      ? `Run \`${sourceContext.testCommandHint}\` to validate your change.`
      : `Check the repository manifest for the project's test runner.`;
    return [
      `**Guided Investigation for #${detail.number} — ${detail.title}** *(Basic mode — Gemini AI is currently unavailable to synthesize a custom patch; click Retry when connected)*`,
      `**1. Problem summary**\n${cleanedBody ? cleanedBody.slice(0, 420) : "No detailed issue body was provided."}`,
      `**2. Relevant files to inspect**\n${fileLines}`,
      `**3. Recommended implementation steps**\n1. Reproduce **#${detail.number}** locally.\n2. Add a failing regression test for the expected behavior.\n3. Update the affected implementation in the file(s) above.\n4. ${testHint}`,
    ].join("\n\n");
  }

  if (/\bdraft\s+a?\s*comment\b|\bcomment\s+asking\b/.test(q)) {
    return [
      `Here is a draft comment you can copy and customize for **#${detail.number}** on GitHub:`,
      "```markdown",
      `Hi maintainers, I reviewed #${detail.number} ("${detail.title}") and would like to help investigate and submit a PR if no one is currently working on it.`,
      ``,
      `Before I start, could you confirm whether the expected behavior and scope described in the issue are still accurate?`,
      "```",
    ].join("\n\n");
  }

  if (/\bsomeone\s+(already\s+)?working\b|\banyone\s+working\b|\bassigned\b/.test(q)) {
    const assigneeNote =
      detail.assignees.length > 0
        ? `It is currently assigned to ${detail.assignees.map((a) => `@${a.login}`).join(", ")}.`
        : `No GitHub user is formally assigned.`;
    const prNote =
      detail.linkedPulls.length > 0
        ? `There ${detail.linkedPulls.length === 1 ? "is" : "are"} **${detail.linkedPulls.length}** linked pull request(s): ${detail.linkedPulls
            .map((p) => `#${p.number} (${p.merged ? "merged" : p.state})`)
            .join(", ")}.`
        : `No linked pull requests were found in the sampled timeline.`;
    return `${assigneeNote} ${prNote}`;
  }

  const hasMergedRelatedPr =
    detail.linkedPulls.some((p) => p.merged) ||
    comments.some((c) => /\bmerged\b[\s\S]{0,40}#\d+|\bfixed\s+in\s+#\d+/i.test(c.body));

  if (/\bshould\s+i\s+work|\bworth\s+(solving|contributing)|\bcan\s+i\s+(pick\s+this\s+up|solve\s+this)\b|\bsuitable\s+for\s+beginners\b/.test(q)) {
    if (detail.state === "closed") {
      return `**No** — **#${detail.number}** is already closed, so it is not available for new work.`;
    }
    if (hasMergedRelatedPr) {
      return `**Conditional** — verify whether the problem still exists before starting. A related pull request was merged, but **#${detail.number}** remains open. Reproduce it against the latest version first.`;
    }
    if (detail.assignees.length > 0 || detail.linkedPulls.some((p) => p.state === "open")) {
      return `**Conditional** — **#${detail.number}** is open, but ${
        detail.assignees.length > 0
          ? `it is assigned to ${detail.assignees.map((a) => `@${a.login}`).join(", ")}`
          : `it has an open linked pull request`
      }. Check the latest comments before starting duplicate work.`;
    }
    if (!detail.body.trim()) {
      return `**Insufficient evidence** — **#${detail.number}** has no description body, so check linked comments or maintainer clarification before committing time.`;
    }
    return `**Yes** — **#${detail.number}** (${detail.title}) is open, unassigned, and has ${detail.commentsCount} comment(s). Note that unassigned status does not guarantee availability; check the discussion and reproduce locally before opening a PR.`;
  }

  if (/\bsummarize\s+(the\s+)?discussion\b/.test(q)) {
    if (comments.length === 0) {
      return `**#${detail.number}** has **${detail.commentsCount}** comments in the sampled view and no maintainer replies recorded yet.`;
    }
    const latestMaintainer = maintainerComments.at(-1);
    const partialNote =
      detail.commentsCount > comments.length
        ? ` (showing ${comments.length} of ${detail.commentsCount} total comments)`
        : "";
    return [
      `**#${detail.number}** has **${detail.commentsCount}** comment(s)${partialNote}, including **${maintainerComments.length}** from maintainers/collaborators.`,
      latestMaintainer
        ? `Latest maintainer note (@${latestMaintainer.author?.login ?? "maintainer"}): "${latestMaintainer.body.slice(0, 180).replace(/\s+/g, " ").trim()}"`
        : `No verified maintainer/collaborator statement was found in the sampled comments.`,
    ].join("\n\n");
  }

  const archNote =
    architecture && architecture.nodes.length > 0
      ? ` Relevant repository layers include ${architecture.nodes
          .slice(0, 3)
          .map((n) => n.label)
          .join(", ")}.`
      : "";

  const isStarterLabeled = detail.labels.some((l) =>
    /good first issue|help wanted|starter|beginner/i.test(l.name),
  );
  const difficultyEst = isStarterLabeled
    ? "Beginner (estimate based on starter labels)"
    : cleanedBody.length > 0
      ? "Intermediate / Unknown (estimate; inspect linked code before starting)"
      : "Unknown (insufficient description details)";

  const partialDiscussionNote =
    detail.commentsCount > comments.length
      ? `Showing ${comments.length} of ${detail.commentsCount} comments (${maintainerComments.length} maintainer replies sampled).`
      : `${detail.commentsCount} comment(s) (${maintainerComments.length} maintainer replies).`;

  return [
    `**Issue #${detail.number} — ${detail.title}** (${detail.state}) in **${repository}**`,
    `**What is happening?**\n${cleanedBody ? cleanedBody.slice(0, 420).trim() : "No issue description body was provided."}`,
    `**Current discussion**\n${partialDiscussionNote}${
      detail.linkedPulls.length > 0
        ? ` Linked PRs: ${detail.linkedPulls.map((p) => `#${p.number} (${p.merged ? "merged" : p.state})`).join(", ")}.`
        : ""
    }`,
    `**How to start**\n${
      detail.assignees.length > 0
        ? `Coordinate with assigned contributor(s) (${detail.assignees.map((a) => `@${a.login}`).join(", ")}) before opening a duplicate PR.`
        : `Reproduce the reported behavior locally and review any maintainer comments before implementing a fix.`
    }${archNote}`,
    `**Difficulty:** ${difficultyEst}`,
  ].join("\n\n");
}

export function buildIssueComparisonFallback(
  question: string,
  repository: string,
  recommendedIssues: ReadonlyArray<IssueSummary>,
): string {
  const pair = recommendedIssues.slice(0, 2);
  if (pair.length < 2) {
    return `Need at least two recommended issues in **${repository}** to compare.`;
  }
  const [a, b] = pair;
  return [
    `Comparison in **${repository}**:`,
    `- **#${a.number} — ${a.title}**: ${a.state}, ${a.assignees.length ? "assigned" : "unassigned"}, ${a.commentsCount} comment(s), labels: ${a.labels.map((l) => l.name).join(", ") || "none"}.`,
    `- **#${b.number} — ${b.title}**: ${b.state}, ${b.assignees.length ? "assigned" : "unassigned"}, ${b.commentsCount} comment(s), labels: ${b.labels.map((l) => l.name).join(", ") || "none"}.`,
  ].join("\n\n");
}
