import { average, hoursBetween, median } from "@/lib/analytics/metrics";
import { githubPaginate, githubRequest } from "@/lib/github/client";
import type {
  Contributor,
  ContributorActivity,
  MonthlyTrend,
  Release,
  RepositoryAnalysis,
  RepositoryMetadata,
  WeeklyActivity,
} from "@/types";

type GitHubIssue = {
  number: number;
  state: "open" | "closed";
  created_at: string;
  closed_at: string | null;
  user: { login: string } | null;
  pull_request?: { url: string };
};
type GitHubComment = {
  issue_url: string;
  created_at: string;
  user: { login: string; type?: string } | null;
};
type GitHubPull = { state: "open" | "closed"; created_at: string; merged_at: string | null };
type GitHubContributor = Contributor;
type GitHubCommit = {
  author: { login: string } | null;
  commit: { author: { date: string } | null };
};

async function optional<T>(loader: () => Promise<T>): Promise<T | null> {
  try {
    return await loader();
  } catch {
    return null;
  }
}

function safePath(repository: string, endpoint: string): string {
  return `/repos/${repository}${endpoint}`;
}

function recentMonths(count = 12): string[] {
  const now = new Date();
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - count + index + 1, 1));
    return date.toISOString().slice(0, 7);
  });
}

function monthFor(timestamp: string | null): string | null {
  if (!timestamp) return null;
  const parsed = new Date(timestamp);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString().slice(0, 7) : null;
}

function trendFor<T>(
  rows: T[],
  createdAt: (row: T) => string | null,
  resolvedAt: (row: T) => string | null,
): MonthlyTrend[] {
  const counts = new Map(recentMonths().map((month) => [month, { month, created: 0, resolved: 0 }]));
  for (const row of rows) {
    const created = monthFor(createdAt(row));
    const resolved = monthFor(resolvedAt(row));
    if (created && counts.has(created)) counts.get(created)!.created += 1;
    if (resolved && counts.has(resolved)) counts.get(resolved)!.resolved += 1;
  }
  return [...counts.values()];
}

export async function analyzeRepository(
  repository: string,
  cachedMetadata?: RepositoryMetadata,
): Promise<Omit<RepositoryAnalysis, "cache">> {
  const [metadata, weekly, participation, contributors, releases, issueRows, comments, pulls, commits] =
    await Promise.all([
      cachedMetadata
        ? Promise.resolve(cachedMetadata)
        : githubRequest<RepositoryMetadata>(`/repos/${repository}`),
      optional(() => githubPaginate<WeeklyActivity>(safePath(repository, "/stats/commit_activity"))),
      optional(() => githubRequest<{ owner: number[]; all: number[] }>(safePath(repository, "/stats/participation"))),
      optional(() => githubPaginate<GitHubContributor>(safePath(repository, "/contributors"), 1)),
      optional(() => githubPaginate<Release>(safePath(repository, "/releases"), 1)),
      optional(() => githubPaginate<GitHubIssue>(safePath(repository, "/issues?state=all&sort=updated&direction=desc"), 1)),
      optional(() => githubPaginate<GitHubComment>(safePath(repository, "/issues/comments?sort=created&direction=desc"), 1)),
      optional(() => githubPaginate<GitHubPull>(safePath(repository, "/pulls?state=all&sort=updated&direction=desc"), 1)),
      optional(() => githubPaginate<GitHubCommit>(safePath(repository, "/commits"), 1)),
    ]);

  if (!metadata) throw new Error("Repository metadata was unavailable.");
  const issues = (issueRows ?? []).filter((issue) => !issue.pull_request);
  const commentsByIssue = new Map<string, GitHubComment[]>();
  for (const comment of comments ?? []) {
    const account = comment.user?.login ?? "";
    if (comment.user?.type === "Bot" || account.endsWith("[bot]")) continue;
    const group = commentsByIssue.get(comment.issue_url) ?? [];
    group.push(comment);
    commentsByIssue.set(comment.issue_url, group);
  }
  const firstResponses: number[] = [];
  const closingTimes: number[] = [];
  let unanswered = 0;
  for (const issue of issues) {
    const issueUrl = `https://api.github.com/repos/${metadata.full_name}/issues/${issue.number}`;
    const first = (commentsByIssue.get(issueUrl) ?? [])
      .filter((comment) => comment.user?.login !== issue.user?.login)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
    if (first) {
      const hours = hoursBetween(issue.created_at, first.created_at);
      if (hours !== null) firstResponses.push(hours);
    } else if (issue.state === "open") {
      unanswered += 1;
    }
    if (issue.closed_at) {
      const days = hoursBetween(issue.created_at, issue.closed_at);
      if (days !== null) closingTimes.push(days / 24);
    }
  }
  const allReleases = releases ?? [];
  const stable = allReleases.filter((release) => !release.draft && !release.prerelease && release.published_at);
  const pullList = pulls ?? [];
  const contributorList = contributors ?? [];
  const weeks = weekly ?? [];
  const recentMonthSet = new Set(recentMonths());
  const commitMonths = new Map<string, Set<string>>();
  for (const commit of commits ?? []) {
    const month = monthFor(commit.commit.author?.date ?? null);
    const login = commit.author?.login;
    if (!month || !login || !recentMonthSet.has(month)) continue;
    const authors = commitMonths.get(month) ?? new Set<string>();
    authors.add(login);
    commitMonths.set(month, authors);
  }
  const observed = new Set<string>();
  const contributorActivity: ContributorActivity[] = (commits ? recentMonths() : []).map((month) => {
    const authors = commitMonths.get(month) ?? new Set<string>();
    const newContributors = [...authors].filter((login) => !observed.has(login));
    for (const login of authors) observed.add(login);
    return { month, active: authors.size, new: newContributors.length };
  });
  const releaseCounts = new Map(recentMonths().map((month) => [month, 0]));
  for (const release of allReleases) {
    const month = monthFor(release.published_at);
    if (month && releaseCounts.has(month)) releaseCounts.set(month, releaseCounts.get(month)! + 1);
  }
  return {
    repository: metadata,
    activity: {
      weekly: weeks,
      participation: participation ?? null,
      contributorActivity,
      coverage: weeks.length ? (weeks.length >= 52 ? "complete" : "partial") : "unavailable",
    },
    issues: {
      sampled: issues.length,
      open: issues.filter((issue) => issue.state === "open").length,
      closed: issues.filter((issue) => issue.state === "closed").length,
      unanswered,
      averageFirstResponseHours: average(firstResponses),
      medianFirstResponseHours: median(firstResponses),
      averageClosingDays: average(closingTimes),
      medianClosingDays: median(closingTimes),
      responses: firstResponses.length,
      trend: issueRows ? trendFor(issues, (issue) => issue.created_at, (issue) => issue.closed_at) : [],
      coverage: issueRows && comments ? "sampled" : "unavailable",
    },
    pulls: {
      sampled: pullList.length,
      open: pullList.filter((pull) => pull.state === "open").length,
      closed: pullList.filter((pull) => pull.state === "closed").length,
      merged: pullList.filter((pull) => pull.merged_at !== null).length,
      trend: pulls ? trendFor(pullList, (pull) => pull.created_at, (pull) => pull.merged_at) : [],
      coverage: pulls ? "sampled" : "unavailable",
    },
    contributors: {
      totalSampled: contributorList.length,
      top: contributorList.slice(0, 10),
      coverage: contributors ? "top-100" : "unavailable",
    },
    releases: {
      items: allReleases,
      totalSampled: allReleases.length,
      latest: stable[0] ?? null,
      monthly: releases ? [...releaseCounts].map(([month, count]) => ({ month, count })) : [],
      coverage: releases ? "sampled" : "unavailable",
    },
    analyzedAt: new Date().toISOString(),
  };
}
