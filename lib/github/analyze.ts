import { average, busFactor, hoursBetween, median } from "@/lib/analytics/metrics";
import {
  GitHubApiError,
  githubPaginateOutcome,
  githubRequest,
  githubRequestOutcome,
} from "@/lib/github/client";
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
  title?: string;
  html_url?: string;
  state: "open" | "closed";
  created_at: string;
  closed_at: string | null;
  comments?: number;
  labels?: { name?: string }[];
  user: { login: string } | null;
  pull_request?: { url: string };
};
type GitHubComment = {
  created_at: string;
  user: { login: string; type?: string } | null;
};
type GitHubPull = { state: "open" | "closed"; created_at: string; merged_at: string | null };
type GitHubContributor = Contributor;
type GitHubCommit = {
  author: { login: string } | null;
  commit: { author: { date: string } | null };
};

type DatasetResult<T> =
  | { status: "ok"; data: T }
  | { status: "empty"; data: T }
  | { status: "pending"; data: null }
  | { status: "rate_limited"; data: null }
  | { status: "failed"; data: null };

async function optionalPaginated<T>(
  loader: () => ReturnType<typeof githubPaginateOutcome<T>>,
): Promise<DatasetResult<T[]>> {
  try {
    const outcome = await loader();
    if (outcome.kind === "pending") return { status: "pending", data: null };
    if (outcome.kind === "empty") return { status: "empty", data: [] };
    return { status: "ok", data: outcome.data };
  } catch (error) {
    if (
      error instanceof GitHubApiError &&
      (error.kind === "rate_limit" || error.kind === "secondary_rate_limit")
    ) {
      return { status: "rate_limited", data: null };
    }
    if (error instanceof GitHubApiError && error.status === 409) {
      return { status: "empty", data: [] };
    }
    return { status: "failed", data: null };
  }
}

async function optionalSingle<T>(
  loader: () => ReturnType<typeof githubRequestOutcome<T>>,
): Promise<DatasetResult<T>> {
  try {
    const outcome = await loader();
    if (outcome.kind === "pending") return { status: "pending", data: null };
    if (outcome.kind === "empty") return { status: "failed", data: null };
    return { status: "ok", data: outcome.data };
  } catch (error) {
    if (
      error instanceof GitHubApiError &&
      (error.kind === "rate_limit" || error.kind === "secondary_rate_limit")
    ) {
      return { status: "rate_limited", data: null };
    }
    return { status: "failed", data: null };
  }
}

export function assertPublicRepository(metadata: RepositoryMetadata): void {
  if (metadata.private !== false || metadata.visibility !== "public") {
    throw new GitHubApiError("Only public repositories are supported.", 403, null, "forbidden");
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

const ISSUE_RESPONSE_SAMPLE_SIZE = 10;
const ISSUE_COMMENT_PAGE_SIZE = 100;
const ISSUE_COMMENT_MAX_PAGES = 1;
const ISSUE_COMMENT_CONCURRENCY = 6;

type IssueResponseOutcome =
  | { kind: "replied"; hours: number }
  | { kind: "no-reply" }
  | { kind: "incomplete" };

async function firstHumanIssueResponse(
  repository: string,
  issue: GitHubIssue,
): Promise<IssueResponseOutcome> {
  // Skip extra HTTP call when GitHub already reports 0 comments on the issue
  if (issue.comments === 0) {
    return { kind: "no-reply" };
  }
  const author = issue.user?.login?.toLowerCase();
  for (let page = 1; page <= ISSUE_COMMENT_MAX_PAGES; page += 1) {
    let comments: GitHubComment[];
    try {
      comments = await githubRequest<GitHubComment[]>(
        safePath(
          repository,
          `/issues/${issue.number}/comments?sort=created&direction=asc&per_page=${ISSUE_COMMENT_PAGE_SIZE}&page=${page}`,
        ),
      );
    } catch {
      return { kind: "incomplete" };
    }

    for (const comment of comments) {
      const login = comment.user?.login ?? "";
      if (
        !login ||
        comment.user?.type === "Bot" ||
        login.toLowerCase().endsWith("[bot]") ||
        login.toLowerCase() === author
      ) {
        continue;
      }
      const hours = hoursBetween(issue.created_at, comment.created_at);
      return hours === null ? { kind: "incomplete" } : { kind: "replied", hours };
    }

    if (comments.length < ISSUE_COMMENT_PAGE_SIZE) return { kind: "no-reply" };
  }
  return { kind: "incomplete" };
}

async function sampleIssueResponses(
  repository: string,
  issues: GitHubIssue[],
): Promise<IssueResponseOutcome[]> {
  const sample = issues.slice(0, ISSUE_RESPONSE_SAMPLE_SIZE);
  const outcomes = new Array<IssueResponseOutcome>(sample.length);
  let nextIndex = 0;
  const workers = Array.from(
    { length: Math.min(ISSUE_COMMENT_CONCURRENCY, sample.length) },
    async () => {
      while (nextIndex < sample.length) {
        const index = nextIndex++;
        outcomes[index] = await firstHumanIssueResponse(repository, sample[index]);
      }
    },
  );
  await Promise.all(workers);
  return outcomes;
}

export async function analyzeRepository(
  repository: string,
  cachedMetadata?: RepositoryMetadata,
): Promise<Omit<RepositoryAnalysis, "cache">> {
  const metadata = cachedMetadata ?? (await githubRequest<RepositoryMetadata>(`/repos/${repository}`));
  if (!metadata) throw new Error("Repository metadata was unavailable.");
  assertPublicRepository(metadata);

  // Start issue comment sampling immediately once /issues resolves,
  // running concurrently with the remaining 6 repository endpoints.
  const issueWithResponsesPromise = optionalPaginated<GitHubIssue>(() =>
    githubPaginateOutcome<GitHubIssue>(
      safePath(repository, "/issues?state=all&sort=updated&direction=desc"),
      1,
    ),
  ).then(async (issueRes) => {
    const issues = (issueRes.data ?? []).filter((issue) => !issue.pull_request);
    const responseOutcomes = issueRes.data
      ? await sampleIssueResponses(metadata.full_name, issues)
      : [];
    return { issueRes, issues, responseOutcomes };
  });

  const [weeklyRes, participationRes, contributorsRes, releasesRes, issueBundle, pullsRes, commitsRes] =
    await Promise.all([
      optionalPaginated<WeeklyActivity>(() =>
        githubPaginateOutcome<WeeklyActivity>(safePath(repository, "/stats/commit_activity")),
      ),
      optionalSingle<{ owner: number[]; all: number[] }>(() =>
        githubRequestOutcome<{ owner: number[]; all: number[] }>(safePath(repository, "/stats/participation")),
      ),
      optionalPaginated<GitHubContributor>(() =>
        githubPaginateOutcome<GitHubContributor>(safePath(repository, "/contributors"), 1),
      ),
      optionalPaginated<Release>(() =>
        githubPaginateOutcome<Release>(safePath(repository, "/releases"), 1),
      ),
      issueWithResponsesPromise,
      optionalPaginated<GitHubPull>(() =>
        githubPaginateOutcome<GitHubPull>(
          safePath(repository, "/pulls?state=all&sort=updated&direction=desc"),
          1,
        ),
      ),
      optionalPaginated<GitHubCommit>(() =>
        githubPaginateOutcome<GitHubCommit>(safePath(repository, "/commits"), 1),
      ),
    ]);

  const weekly = weeklyRes.data;
  const participation = participationRes.data;
  const contributors = contributorsRes.data;
  const releases = releasesRes.data;
  const { issueRes, issues, responseOutcomes } = issueBundle;
  const issueRows = issueRes.data;
  const pulls = pullsRes.data;
  const commits = commitsRes.data;
  const firstResponses = responseOutcomes.flatMap((outcome) =>
    outcome.kind === "replied" ? [outcome.hours] : [],
  );
  const closingTimes: number[] = [];
  for (const issue of issues) {
    if (issue.closed_at) {
      const days = hoursBetween(issue.created_at, issue.closed_at);
      if (days !== null) closingTimes.push(days / 24);
    }
  }
  const sampledResponseIssues = issues.slice(0, ISSUE_RESPONSE_SAMPLE_SIZE);
  const unanswered = sampledResponseIssues.filter((issue, index) =>
    issue.state === "open" && responseOutcomes[index]?.kind === "no-reply",
  ).length;
  const allReleases = (releases ?? []).map((release) => ({
    ...release,
    body: release.body ? release.body.slice(0, 600) : null,
  }));
  const starterIssues = issues
    .filter(
      (issue) =>
        issue.state === "open" &&
        (issue.labels ?? []).some((label) =>
          /good first issue|help wanted|starter|beginner/i.test(label.name ?? ""),
        ),
    )
    .slice(0, 6)
    .map((issue) => ({
      number: issue.number,
      title: issue.title || `Issue #${issue.number}`,
      html_url: issue.html_url || `${metadata.html_url}/issues/${issue.number}`,
      labels: (issue.labels ?? []).map((l) => l.name ?? "").filter(Boolean).slice(0, 3),
      comments: issue.comments ?? 0,
      created_at: issue.created_at,
    }));
  const stable = allReleases.filter((release) => !release.draft && !release.prerelease && release.published_at);
  const pullList = pulls ?? [];
  const pullMergeTimes = pullList.flatMap((pull) => {
    if (!pull.merged_at) return [];
    const hours = hoursBetween(pull.created_at, pull.merged_at);
    return hours === null ? [] : [hours];
  });
  const closedPullsCount = pullList.filter((pull) => pull.state === "closed").length;
  const mergedPullsCount = pullList.filter((pull) => pull.merged_at !== null).length;
  const contributorList = contributors ?? [];
  const contributorConcentration = busFactor(contributorList.map((person) => person.contributions));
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
  const activityCoverage =
    weeklyRes.status === "pending"
      ? "pending"
      : weeklyRes.status === "rate_limited"
        ? "rate_limited"
        : weeklyRes.status === "failed"
          ? "unavailable"
          : weeklyRes.status === "empty" || weeks.length === 0
            ? "empty"
            : weeks.length >= 52
              ? "complete"
              : "partial";

  const issuesCoverage =
    issueRes.status === "rate_limited"
      ? "rate_limited"
      : issueRes.status === "failed"
        ? "unavailable"
        : issueRes.status === "empty"
          ? "empty"
          : "sampled";

  const pullsCoverage =
    pullsRes.status === "rate_limited"
      ? "rate_limited"
      : pullsRes.status === "failed"
        ? "unavailable"
        : pullsRes.status === "empty"
          ? "empty"
          : "sampled";

  const contributorsCoverage =
    contributorsRes.status === "rate_limited"
      ? "rate_limited"
      : contributorsRes.status === "failed"
        ? "unavailable"
        : contributorsRes.status === "empty"
          ? "empty"
          : "top-100";

  const releasesCoverage =
    releasesRes.status === "rate_limited"
      ? "rate_limited"
      : releasesRes.status === "failed"
        ? "unavailable"
        : releasesRes.status === "empty"
          ? "empty"
          : "sampled";

  return {
    repository: metadata,
    activity: {
      weekly: weeks,
      participation: participation ?? null,
      contributorActivity,
      coverage: activityCoverage,
    },
    issues: {
      sampled: issues.length,
      open: issues.filter((issue) => issue.state === "open").length,
      closed: issues.filter((issue) => issue.state === "closed").length,
      unanswered,
      responseOutcomes: {
        sampled: responseOutcomes.length,
        replied: responseOutcomes.filter((outcome) => outcome.kind === "replied").length,
        confirmedNoReply: responseOutcomes.filter((outcome) => outcome.kind === "no-reply").length,
        incomplete: responseOutcomes.filter((outcome) => outcome.kind === "incomplete").length,
      },
      responseSamplingMethod: "issue-specific-v1",
      starterIssues,
      averageFirstResponseHours: average(firstResponses),
      medianFirstResponseHours: median(firstResponses),
      averageClosingDays: average(closingTimes),
      medianClosingDays: median(closingTimes),
      responses: firstResponses.length,
      trend: issueRows ? trendFor(issues, (issue) => issue.created_at, (issue) => issue.closed_at) : [],
      coverage: issuesCoverage,
    },
    pulls: {
      sampled: pullList.length,
      open: pullList.filter((pull) => pull.state === "open").length,
      closed: closedPullsCount,
      merged: mergedPullsCount,
      medianMergeHours: median(pullMergeTimes),
      mergeRatePct: closedPullsCount > 0 ? Math.round((mergedPullsCount / closedPullsCount) * 100) : null,
      trend: pulls ? trendFor(pullList, (pull) => pull.created_at, (pull) => pull.merged_at) : [],
      coverage: pullsCoverage,
    },
    contributors: {
      totalSampled: contributorList.length,
      top: contributorList.slice(0, 10),
      busFactor50: contributorConcentration.count,
      topSharePct: contributorConcentration.topSharePct,
      coverage: contributorsCoverage,
    },
    releases: {
      items: allReleases,
      totalSampled: allReleases.length,
      latest: stable[0] ?? null,
      monthly: releases ? [...releaseCounts].map(([month, count]) => ({ month, count })) : [],
      coverage: releasesCoverage,
    },
    analyzedAt: new Date().toISOString(),
  };
}
