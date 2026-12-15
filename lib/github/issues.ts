import { deleteMemoryCacheKey, getOrSet } from "@/lib/cache/memory";
import { assertPublicRepository } from "@/lib/github/analyze";
import {
  GitHubApiError,
  getRequestTokenScope,
  githubRequest,
  githubRequestOutcome,
  hasRequestGitHubToken,
} from "@/lib/github/client";
import type {
  IssueComment,
  IssueCommentsResponse,
  IssueCountsSummary,
  IssueDetail,
  IssueLabel,
  IssueLinkedPull,
  IssueListResponse,
  IssueSummary,
  IssueUser,
  RepositoryMetadata,
} from "@/types";

const ISSUE_LIST_TTL_SEC = 180;
const ISSUE_DETAIL_TTL_SEC = 180;
const ISSUE_COMMENTS_TTL_SEC = 180;
const ISSUE_COUNTS_TTL_SEC = 300;
const REPO_LABELS_TTL_SEC = 1200;

interface RawGitHubUser {
  login: string;
  avatar_url: string;
  html_url: string;
  type?: string;
}

interface RawGitHubLabel {
  name: string;
  color: string;
  description?: string | null;
}

interface RawGitHubIssue {
  number: number;
  title: string;
  state: "open" | "closed";
  state_reason?: string | null;
  html_url: string;
  created_at: string;
  updated_at: string;
  comments: number;
  body?: string | null;
  user: RawGitHubUser | null;
  assignees?: RawGitHubUser[];
  labels?: RawGitHubLabel[];
  milestone?: { number: number; title: string; state: "open" | "closed" } | null;
  pull_request?: { url: string };
  author_association?: string | null;
}

interface RawGitHubComment {
  id: number;
  body?: string | null;
  created_at: string;
  updated_at: string;
  html_url: string;
  user: RawGitHubUser | null;
  author_association?: string;
}

interface RawSearchResponse {
  total_count: number;
  incomplete_results?: boolean;
  items: RawGitHubIssue[];
}

interface RawTimelineEvent {
  event?: string;
  source?: {
    issue?: {
      number: number;
      title: string;
      state: "open" | "closed";
      html_url: string;
      pull_request?: { merged_at?: string | null };
    };
  };
}

function mapUser(user: RawGitHubUser | null | undefined): IssueUser | null {
  if (!user?.login) return null;
  return {
    login: user.login,
    avatarUrl: user.avatar_url,
    htmlUrl: user.html_url,
    type: user.type,
  };
}

function mapLabels(labels: RawGitHubLabel[] | undefined): IssueLabel[] {
  return (labels ?? [])
    .filter((l) => Boolean(l?.name))
    .map((l) => ({
      name: l.name,
      color: (l.color || "7057f5").replace(/^#/, ""),
      description: l.description ?? null,
    }));
}

function buildBodyPreview(body: string | null | undefined): string {
  if (!body) return "";
  const compact = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_`~|-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return compact.length > 180 ? `${compact.slice(0, 177).trim()}…` : compact;
}

function mapIssueSummary(raw: RawGitHubIssue): IssueSummary {
  return {
    number: raw.number,
    title: raw.title,
    state: raw.state,
    htmlUrl: raw.html_url,
    createdAt: raw.created_at,
    updatedAt: raw.updated_at,
    commentsCount: raw.comments ?? 0,
    author: mapUser(raw.user),
    assignees: (raw.assignees ?? []).map(mapUser).filter((u): u is IssueUser => u !== null),
    labels: mapLabels(raw.labels),
    milestone: raw.milestone
      ? { number: raw.milestone.number, title: raw.milestone.title, state: raw.milestone.state }
      : null,
    bodyPreview: buildBodyPreview(raw.body),
  };
}

async function getVerifiedPublicMetadata(
  repository: string,
  forceRefresh = false,
): Promise<RepositoryMetadata> {
  const normalized = repository.toLowerCase();
  const hasToken = hasRequestGitHubToken();
  const scope = getRequestTokenScope();
  const key = `metadata:v2:${scope}:${normalized}`;

  if (forceRefresh) {
    deleteMemoryCacheKey(key);
  }

  if (hasToken) {
    const fetched = await githubRequest<RepositoryMetadata>(`/repos/${repository}`);
    assertPublicRepository(fetched);
    return fetched;
  }

  const cached = await getOrSet<RepositoryMetadata>(key, 3600, async () => {
    const fetched = await githubRequest<RepositoryMetadata>(`/repos/${repository}`);
    assertPublicRepository(fetched);
    return fetched;
  });
  assertPublicRepository(cached.value);
  return cached.value;
}

async function searchIssueCount(query: string): Promise<number | null> {
  try {
    const outcome = await githubRequestOutcome<RawSearchResponse>(
      `/search/issues?q=${encodeURIComponent(query)}&per_page=1`,
    );
    return outcome.kind === "ok" ? outcome.data.total_count : null;
  } catch {
    return null;
  }
}

export async function getIssueCounts(
  repository: string,
  options?: { forceRefresh?: boolean },
): Promise<IssueCountsSummary> {
  const metadata = await getVerifiedPublicMetadata(repository, options?.forceRefresh);
  const fullName = metadata.full_name || repository;
  if (metadata.has_issues === false) {
    return {
      openCount: null,
      closedCount: null,
      goodFirstIssueCount: null,
      helpWantedCount: null,
      issuesEnabled: false,
      unavailableReason: "Issues are disabled for this repository.",
      cacheSource: "fresh",
    };
  }

  const scope = getRequestTokenScope();
  const key = `issues:counts:v1:${scope}:${fullName.toLowerCase()}`;
  if (options?.forceRefresh) deleteMemoryCacheKey(key);

  const cached = await getOrSet<Omit<IssueCountsSummary, "cacheSource">>(
    key,
    ISSUE_COUNTS_TTL_SEC,
    async () => {
      const [openCount, closedCount, goodFirstIssueCount, helpWantedCount] = await Promise.all([
        searchIssueCount(`repo:${fullName} is:issue is:open`),
        searchIssueCount(`repo:${fullName} is:issue is:closed`),
        searchIssueCount(`repo:${fullName} is:issue is:open label:"good first issue"`),
        searchIssueCount(`repo:${fullName} is:issue is:open label:"help wanted"`),
      ]);
      const allFailed =
        openCount === null &&
        closedCount === null &&
        goodFirstIssueCount === null &&
        helpWantedCount === null;
      return {
        openCount,
        closedCount,
        goodFirstIssueCount,
        helpWantedCount,
        issuesEnabled: true,
        ...(allFailed ? { unavailableReason: "GitHub Search quota temporarily unavailable." } : {}),
      };
    },
  );

  return {
    ...cached.value,
    cacheSource: cached.hit ? "memory" : "fresh",
  };
}

export async function getRepositoryLabels(
  repository: string,
  options?: { forceRefresh?: boolean },
): Promise<{ items: IssueLabel[]; cacheSource: "fresh" | "memory" }> {
  const metadata = await getVerifiedPublicMetadata(repository, options?.forceRefresh);
  const fullName = metadata.full_name || repository;
  const scope = getRequestTokenScope();
  const key = `issues:labels:v1:${scope}:${fullName.toLowerCase()}`;
  if (options?.forceRefresh) deleteMemoryCacheKey(key);

  const cached = await getOrSet<IssueLabel[]>(key, REPO_LABELS_TTL_SEC, async () => {
    const raw = await githubRequest<RawGitHubLabel[]>(
      `/repos/${fullName}/labels?per_page=100`,
    );
    return mapLabels(raw).sort((a, b) => a.name.localeCompare(b.name));
  });

  return {
    items: cached.value,
    cacheSource: cached.hit ? "memory" : "fresh",
  };
}

export interface IssueQueryParams {
  repository: string;
  state?: "open" | "closed" | "all";
  sort?: "created" | "updated" | "comments";
  direction?: "desc" | "asc";
  page?: number;
  perPage?: 25 | 50 | 100;
  q?: string;
  labels?: string[];
  assignment?: "all" | "assigned" | "unassigned";
  author?: string;
  assignee?: string;
  createdAfter?: string;
  updatedAfter?: string;
  forceRefresh?: boolean;
}

export async function getIssuesList(params: IssueQueryParams): Promise<IssueListResponse> {
  const metadata = await getVerifiedPublicMetadata(params.repository, params.forceRefresh);
  const fullName = metadata.full_name || params.repository;
  const state = params.state ?? "open";
  const sort = params.sort ?? "created";
  const direction = params.direction ?? "desc";
  const page = Math.max(1, params.page ?? 1);
  const perPage = params.perPage ?? 25;
  const q = params.q?.trim() ?? "";
  const labels = (params.labels ?? []).map((l) => l.trim()).filter(Boolean);
  const assignment = params.assignment ?? "all";
  const author = params.author?.trim() ?? "";
  const assignee = params.assignee?.trim() ?? "";
  const createdAfter = params.createdAfter?.trim() ?? "";
  const updatedAfter = params.updatedAfter?.trim() ?? "";

  if (metadata.has_issues === false) {
    return {
      items: [],
      page,
      perPage,
      hasNextPage: false,
      hasPrevPage: false,
      totalCount: 0,
      searchLimited: false,
      issuesEnabled: false,
      source: "rest",
      cacheSource: "fresh",
    };
  }

  const scope = getRequestTokenScope();
  const fingerprint = JSON.stringify({
    state,
    sort,
    direction,
    page,
    perPage,
    q,
    labels,
    assignment,
    author,
    assignee,
    createdAfter,
    updatedAfter,
  });
  const key = `issues:list:v1:${scope}:${fullName.toLowerCase()}:${fingerprint}`;
  if (params.forceRefresh) deleteMemoryCacheKey(key);

  const cached = await getOrSet<Omit<IssueListResponse, "cacheSource">>(
    key,
    ISSUE_LIST_TTL_SEC,
    async () => {
      // 1. Direct issue #number lookup
      const directMatch = /^#?(\d{1,7})$/.exec(q);
      if (directMatch) {
        const issueNumber = Number(directMatch[1]);
        try {
          const item = await githubRequest<RawGitHubIssue>(
            `/repos/${fullName}/issues/${issueNumber}`,
          );
          if (item.pull_request) {
            return {
              items: [],
              page: 1,
              perPage,
              hasNextPage: false,
              hasPrevPage: false,
              totalCount: 0,
              searchLimited: false,
              issuesEnabled: true,
              source: "direct",
            };
          }
          return {
            items: [mapIssueSummary(item)],
            page: 1,
            perPage,
            hasNextPage: false,
            hasPrevPage: false,
            totalCount: 1,
            searchLimited: false,
            issuesEnabled: true,
            source: "direct",
          };
        } catch (err) {
          if (err instanceof GitHubApiError && err.status === 404) {
            return {
              items: [],
              page: 1,
              perPage,
              hasNextPage: false,
              hasPrevPage: false,
              totalCount: 0,
              searchLimited: false,
              issuesEnabled: true,
              source: "direct",
            };
          }
          throw err;
        }
      }

      const needsSearch =
        Boolean(q) ||
        labels.length > 0 ||
        assignment !== "all" ||
        Boolean(author) ||
        Boolean(assignee) ||
        Boolean(createdAfter) ||
        Boolean(updatedAfter);

      // 2. Filtered or text search via GitHub Search API (natively excludes PRs)
      if (needsSearch) {
        const qualifiers = [`repo:${fullName}`, "is:issue"];
        if (state === "open" || state === "closed") qualifiers.push(`is:${state}`);
        if (assignment === "unassigned") qualifiers.push("no:assignee");
        else if (assignment === "assigned") qualifiers.push("is:assigned");
        if (author) qualifiers.push(`author:${author.replace(/^@/, "")}`);
        if (assignee) qualifiers.push(`assignee:${assignee.replace(/^@/, "")}`);
        if (createdAfter) qualifiers.push(`created:>=${createdAfter}`);
        if (updatedAfter) qualifiers.push(`updated:>=${updatedAfter}`);
        for (const label of labels) {
          const escaped = label.replace(/"/g, '\\"');
          qualifiers.push(`label:"${escaped}"`);
        }
        const searchQuery = [q, ...qualifiers].filter(Boolean).join(" ");
        const result = await githubRequest<RawSearchResponse>(
          `/search/issues?q=${encodeURIComponent(searchQuery)}&sort=${sort}&order=${direction}&per_page=${perPage}&page=${page}`,
        );
        const items = (result.items ?? [])
          .filter((item) => !item.pull_request)
          .map(mapIssueSummary);
        const cappedTotal = Math.min(result.total_count, 1000);
        return {
          items,
          page,
          perPage,
          hasNextPage: page * perPage < cappedTotal && items.length > 0,
          hasPrevPage: page > 1,
          totalCount: result.total_count,
          searchLimited: result.total_count > 1000 || Boolean(result.incomplete_results),
          issuesEnabled: true,
          source: "search",
        };
      }

      // 3. Unfiltered browsing via REST /issues (supports repos with >1,000 issues)
      // Step through REST pages of 100 so filtering out PRs never underfills a page.
      const startIndex = (page - 1) * perPage;
      const neededPlusOne = startIndex + perPage + 1;
      const pureIssues: RawGitHubIssue[] = [];
      let restPage = 1;
      let exhausted = false;
      const MAX_REST_PAGES = 6;

      while (pureIssues.length < neededPlusOne && restPage <= MAX_REST_PAGES) {
        const batch = await githubRequest<RawGitHubIssue[]>(
          `/repos/${fullName}/issues?state=${state}&sort=${sort}&direction=${direction}&per_page=100&page=${restPage}`,
        );
        for (const item of batch) {
          if (!item.pull_request) pureIssues.push(item);
        }
        if (batch.length < 100) {
          exhausted = true;
          break;
        }
        restPage += 1;
      }

      const pageSlice = pureIssues.slice(startIndex, startIndex + perPage).map(mapIssueSummary);
      const hasNextPage =
        pureIssues.length > startIndex + perPage || (!exhausted && pageSlice.length === perPage);

      return {
        items: pageSlice,
        page,
        perPage,
        hasNextPage,
        hasPrevPage: page > 1,
        totalCount: null,
        searchLimited: false,
        issuesEnabled: true,
        source: "rest",
      };
    },
  );

  return {
    ...cached.value,
    cacheSource: cached.hit ? "memory" : "fresh",
  };
}

export async function getIssueDetail(
  repository: string,
  issueNumber: number,
  options?: { forceRefresh?: boolean },
): Promise<IssueDetail & { cacheSource: "fresh" | "memory" }> {
  const metadata = await getVerifiedPublicMetadata(repository, options?.forceRefresh);
  const fullName = metadata.full_name || repository;
  const scope = getRequestTokenScope();
  const key = `issues:detail:v1:${scope}:${fullName.toLowerCase()}:${issueNumber}`;
  if (options?.forceRefresh) deleteMemoryCacheKey(key);

  const cached = await getOrSet<IssueDetail>(key, ISSUE_DETAIL_TTL_SEC, async () => {
    const [issueRaw, timelineOutcome] = await Promise.all([
      githubRequest<RawGitHubIssue>(`/repos/${fullName}/issues/${issueNumber}`),
      githubRequestOutcome<RawTimelineEvent[]>(
        `/repos/${fullName}/issues/${issueNumber}/timeline?per_page=30`,
      ).catch(() => ({ kind: "empty" as const })),
    ]);

    if (issueRaw.pull_request) {
      throw new GitHubApiError(
        `#${issueNumber} is a pull request, not an issue.`,
        404,
        null,
        "not_found",
      );
    }

    const linkedPullsMap = new Map<number, IssueLinkedPull>();
    if (timelineOutcome.kind === "ok" && Array.isArray(timelineOutcome.data)) {
      for (const ev of timelineOutcome.data) {
        const linked = ev.source?.issue;
        if (ev.event === "cross-referenced" && linked?.pull_request && !linkedPullsMap.has(linked.number)) {
          linkedPullsMap.set(linked.number, {
            number: linked.number,
            title: linked.title,
            state: linked.state,
            merged: Boolean(linked.pull_request.merged_at),
            htmlUrl: linked.html_url,
          });
        }
      }
    }

    return {
      ...mapIssueSummary(issueRaw),
      body: issueRaw.body ?? "",
      stateReason: issueRaw.state_reason ?? null,
      authorAssociation: issueRaw.author_association ?? null,
      linkedPulls: [...linkedPullsMap.values()].slice(0, 6),
    };
  });

  return {
    ...cached.value,
    cacheSource: cached.hit ? "memory" : "fresh",
  };
}

export async function getIssueComments(
  repository: string,
  issueNumber: number,
  options?: { page?: number; perPage?: number; totalComments?: number; forceRefresh?: boolean },
): Promise<IssueCommentsResponse> {
  const metadata = await getVerifiedPublicMetadata(repository, options?.forceRefresh);
  const fullName = metadata.full_name || repository;
  const page = Math.max(1, options?.page ?? 1);
  const perPage = Math.min(100, Math.max(10, options?.perPage ?? 30));
  const scope = getRequestTokenScope();
  const key = `issues:comments:v1:${scope}:${fullName.toLowerCase()}:${issueNumber}:${page}:${perPage}`;
  if (options?.forceRefresh) deleteMemoryCacheKey(key);

  const cached = await getOrSet<Omit<IssueCommentsResponse, "cacheSource">>(
    key,
    ISSUE_COMMENTS_TTL_SEC,
    async () => {
      const raw = await githubRequest<RawGitHubComment[]>(
        `/repos/${fullName}/issues/${issueNumber}/comments?sort=created&direction=asc&per_page=${perPage}&page=${page}`,
      );
      const items: IssueComment[] = raw.map((c) => ({
        id: c.id,
        body: c.body ?? "",
        createdAt: c.created_at,
        updatedAt: c.updated_at,
        htmlUrl: c.html_url,
        author: mapUser(c.user),
        authorAssociation: c.author_association ?? "NONE",
      }));
      return {
        items,
        page,
        perPage,
        hasNextPage: raw.length === perPage,
        totalComments: options?.totalComments ?? items.length,
      };
    },
  );

  return {
    ...cached.value,
    cacheSource: cached.hit ? "memory" : "fresh",
  };
}
