import { getSessionGitHubToken } from "@/components/dashboard/formatters";
import type {
  IssueComment,
  IssueCommentsResponse,
  IssueDetail,
  IssueSummary,
  RepositoryArchitecture,
} from "@/types";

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
): Promise<{ items: IssueSummary[]; scopeNote: string }> {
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

  // If strict label combo returned nothing, broaden once to open issues
  if (filtered.length === 0 && spec.labels.length > 0) {
    const fallbackQs = new URLSearchParams({
      repo: repository,
      state: "open",
      sort: "updated",
      direction: "desc",
      page: "1",
      perPage: "25",
    });
    const fallbackRes = await fetch(`/api/issues?${fallbackQs.toString()}`, { headers, signal });
    if (fallbackRes.ok) {
      const fallbackJson = (await fallbackRes.json()) as { items: IssueSummary[] };
      filtered = fallbackJson.items.filter((i) => i.state === "open");
      return {
        items: filtered.slice(0, spec.limit),
        scopeNote: `No open issues matched exact label filter (${spec.labels.join(", ")}); showing recent open issues from page 1 instead.`,
      };
    }
  }

  const scopeNote =
    data.totalCount !== null
      ? `Sampled top ${Math.min(25, data.items.length)} of ${data.totalCount.toLocaleString()} matching open issues${data.searchLimited ? " (GitHub Search capped at 1,000)" : ""}.`
      : `Sampled ${data.items.length} recent open issues from ${repository}.`;

  return {
    items: filtered.slice(0, Math.max(spec.limit, 5)),
    scopeNote,
  };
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
): string {
  const q = question.toLowerCase();
  const maintainerComments = comments.filter(
    (c) =>
      c.authorAssociation === "OWNER" ||
      c.authorAssociation === "MEMBER" ||
      c.authorAssociation === "COLLABORATOR",
  );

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

  if (/\bshould\s+i\s+work\b/.test(q)) {
    if (detail.state === "closed") {
      return `**No** — **#${detail.number}** is already closed, so it is not available for new work.`;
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
    return `**Yes** — **#${detail.number}** (${detail.title}) is open, unassigned, and has ${detail.commentsCount} comment(s). Confirm there are no unlinked draft PRs in the discussion, then reproduce locally before opening a PR.`;
  }

  if (/\bsummarize\s+(the\s+)?discussion\b/.test(q)) {
    if (comments.length === 0) {
      return `**#${detail.number}** has **${detail.commentsCount}** comments in the sampled view and no maintainer replies recorded yet.`;
    }
    const latestMaintainer = maintainerComments.at(-1);
    return [
      `**#${detail.number}** has **${detail.commentsCount}** comment(s) (${maintainerComments.length} from maintainers/collaborators in the sampled ${comments.length}).`,
      latestMaintainer
        ? `Latest maintainer note (@${latestMaintainer.author?.login ?? "maintainer"}): "${latestMaintainer.body.slice(0, 180).replace(/\s+/g, " ").trim()}"`
        : `No verified maintainer/collaborator statement was found in the first ${comments.length} comments.`,
    ].join("\n\n");
  }

  const archNote =
    architecture && architecture.nodes.length > 0
      ? ` Relevant repository layers include ${architecture.nodes
          .slice(0, 3)
          .map((n) => n.label)
          .join(", ")}.`
      : "";

  return [
    `**#${detail.number} — ${detail.title}** (${detail.state}) in **${repository}**`,
    detail.bodyPreview ? `**Summary:** ${detail.bodyPreview}` : `No issue description body was provided.`,
    `**Signals:** ${detail.labels.map((l) => `\`${l.name}\``).join(", ") || "No labels"} · ${
      detail.assignees.length > 0
        ? `Assigned to ${detail.assignees.map((a) => `@${a.login}`).join(", ")}`
        : "Unassigned"
    } · ${detail.commentsCount} comments (${maintainerComments.length} maintainer replies sampled).${archNote}`,
  ].join("\n\n");
}
