import { deleteMemoryCacheKey, getOrSet } from "@/lib/cache/memory";
import { assertPublicRepository } from "@/lib/github/analyze";
import {
  GitHubApiError,
  getRequestTokenScope,
  githubGraphQL,
  githubRequest,
  githubRequestOutcome,
  hasAnyGitHubToken,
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
  cursor?: string;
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

const REST_BATCH_PAGE_BUDGET = 10;

function parseRestCursor(cursor: string | undefined, fallbackPage: number): {
  restPage: number;
  offset: number;
  logicalPage: number;
} {
  if (!cursor) {
    return { restPage: 1, offset: 0, logicalPage: Math.max(1, fallbackPage) };
  }
  const match = /^rest:(\d+):(\d+):(\d+)$/.exec(cursor.trim());
  if (!match) {
    throw new GitHubApiError("Invalid pagination cursor.", 400, null, "invalid");
  }
  const restPage = Number(match[1]);
  const offset = Number(match[2]);
  const logicalPage = Number(match[3]);
  if (restPage < 1 || offset < 0 || offset >= 100 || logicalPage < 1) {
    throw new GitHubApiError("Invalid pagination cursor.", 400, null, "invalid");
  }
  return { restPage, offset, logicalPage };
}

interface GraphQLIssueNode {
  number: number;
  title: string;
  state: "OPEN" | "CLOSED";
  url: string;
  createdAt: string;
  updatedAt: string;
  bodyText?: string;
  comments: { totalCount: number };
  author: { login: string; avatarUrl: string; url: string } | null;
  assignees: { nodes: { login: string; avatarUrl: string; url: string }[] };
  labels: { nodes: { name: string; color: string; description?: string | null }[] };
  milestone: { number: number; title: string; state: "OPEN" | "CLOSED" } | null;
}

interface GraphQLIssuesResponse {
  repository: {
    hasIssuesEnabled: boolean;
    issues: {
      totalCount: number;
      pageInfo: {
        hasNextPage: boolean;
        hasPreviousPage: boolean;
        startCursor: string | null;
        endCursor: string | null;
      };
      nodes: GraphQLIssueNode[];
    };
  } | null;
}

async function getIssuesViaGraphQL(params: {
  fullName: string;
  state: "open" | "closed" | "all";
  sort: "created" | "updated" | "comments";
  direction: "desc" | "asc";
  page: number;
  perPage: 25 | 50 | 100;
  cursor?: string;
}): Promise<Omit<IssueListResponse, "cacheSource">> {
  const [owner, name] = params.fullName.split("/");
  const states =
    params.state === "open"
      ? ["OPEN"]
      : params.state === "closed"
        ? ["CLOSED"]
        : ["OPEN", "CLOSED"];
  const field =
    params.sort === "updated"
      ? "UPDATED_AT"
      : params.sort === "comments"
        ? "COMMENTS"
        : "CREATED_AT";
  const dir = params.direction === "asc" ? "ASC" : "DESC";

  let after: string | null = null;
  let before: string | null = null;
  if (params.cursor) {
    if (params.cursor.startsWith("gql:after:")) {
      after = params.cursor.slice("gql:after:".length);
    } else if (params.cursor.startsWith("gql:before:")) {
      before = params.cursor.slice("gql:before:".length);
    } else if (!params.cursor.startsWith("rest:")) {
      throw new GitHubApiError("Invalid or expired pagination cursor.", 400, null, "invalid");
    }
  }

  const query = `
    query RepoIssues($owner: String!, $name: String!, $states: [IssueState!], $orderBy: IssueOrder, $first: Int, $after: String, $last: Int, $before: String) {
      repository(owner: $owner, name: $name) {
        hasIssuesEnabled
        issues(states: $states, orderBy: $orderBy, first: $first, after: $after, last: $last, before: $before) {
          totalCount
          pageInfo {
            hasNextPage
            hasPreviousPage
            startCursor
            endCursor
          }
          nodes {
            number
            title
            state
            url
            createdAt
            updatedAt
            bodyText
            comments { totalCount }
            author { login avatarUrl url }
            assignees(first: 5) { nodes { login avatarUrl url } }
            labels(first: 10) { nodes { name color description } }
            milestone { number title state }
          }
        }
      }
    }
  `;

  const data = await githubGraphQL<GraphQLIssuesResponse>(query, {
    owner,
    name,
    states,
    orderBy: { field, direction: dir },
    first: before ? null : params.perPage,
    after,
    last: before ? params.perPage : null,
    before,
  });

  if (!data.repository) {
    throw new GitHubApiError("Repository not found or not publicly accessible.", 404, null, "not_found");
  }
  if (!data.repository.hasIssuesEnabled) {
    return {
      items: [],
      page: 1,
      perPage: params.perPage,
      hasNextPage: false,
      hasPrevPage: false,
      nextCursor: null,
      prevCursor: null,
      totalCount: 0,
      searchLimited: false,
      issuesEnabled: false,
      source: "graphql",
    };
  }

  const conn = data.repository.issues;
  const items: IssueSummary[] = conn.nodes.map((node) => ({
    number: node.number,
    title: node.title,
    state: node.state === "OPEN" ? "open" : "closed",
    htmlUrl: node.url,
    createdAt: node.createdAt,
    updatedAt: node.updatedAt,
    commentsCount: node.comments.totalCount,
    author: node.author
      ? { login: node.author.login, avatarUrl: node.author.avatarUrl, htmlUrl: node.author.url }
      : null,
    assignees: node.assignees.nodes.map((a) => ({
      login: a.login,
      avatarUrl: a.avatarUrl,
      htmlUrl: a.url,
    })),
    labels: node.labels.nodes.map((l) => ({
      name: l.name,
      color: (l.color || "7057f5").replace(/^#/, ""),
      description: l.description ?? null,
    })),
    milestone: node.milestone
      ? {
          number: node.milestone.number,
          title: node.milestone.title,
          state: node.milestone.state === "OPEN" ? "open" : "closed",
        }
      : null,
    bodyPreview: buildBodyPreview(node.bodyText),
  }));

  return {
    items,
    page: params.page,
    perPage: params.perPage,
    hasNextPage: conn.pageInfo.hasNextPage,
    hasPrevPage: conn.pageInfo.hasPreviousPage || Boolean(after) || params.page > 1,
    nextCursor:
      conn.pageInfo.hasNextPage && conn.pageInfo.endCursor
        ? `gql:after:${conn.pageInfo.endCursor}`
        : null,
    prevCursor:
      conn.pageInfo.hasPreviousPage && conn.pageInfo.startCursor
        ? `gql:before:${conn.pageInfo.startCursor}`
        : null,
    totalCount: conn.totalCount,
    searchLimited: false,
    issuesEnabled: true,
    source: "graphql",
  };
}

async function getIssuesViaRestContinuation(params: {
  fullName: string;
  state: "open" | "closed" | "all";
  sort: "created" | "updated" | "comments";
  direction: "desc" | "asc";
  page: number;
  perPage: 25 | 50 | 100;
  cursor?: string;
}): Promise<Omit<IssueListResponse, "cacheSource">> {
  const { restPage: startRestPage, offset: startOffset, logicalPage } = parseRestCursor(
    params.cursor,
    params.page,
  );

  // Legacy numeric page without cursor: walk forward from page 1 only if page > 1 and no cursor was supplied
  const collected: IssueSummary[] = [];
  let currentRestPage = startRestPage;
  let currentOffset = startOffset;
  let pagesFetched = 0;
  let exhausted = false;
  let nextRestPage = currentRestPage;
  let nextOffset = 0;

  while (collected.length < params.perPage && pagesFetched < REST_BATCH_PAGE_BUDGET) {
    const batch = await githubRequest<RawGitHubIssue[]>(
      `/repos/${params.fullName}/issues?state=${params.state}&sort=${params.sort}&direction=${params.direction}&per_page=100&page=${currentRestPage}`,
    );
    pagesFetched += 1;

    let consumedAllInBatch = true;
    for (let idx = currentOffset; idx < batch.length; idx += 1) {
      const item = batch[idx];
      if (!item.pull_request) {
        collected.push(mapIssueSummary(item));
        if (collected.length === params.perPage) {
          // Check if there are still unconsumed pure issues on this same REST page
          const hasMoreInBatch = batch.slice(idx + 1).some((rem) => !rem.pull_request);
          if (hasMoreInBatch) {
            nextRestPage = currentRestPage;
            nextOffset = idx + 1;
            consumedAllInBatch = false;
          } else {
            nextRestPage = currentRestPage + 1;
            nextOffset = 0;
          }
          break;
        }
      }
    }

    if (collected.length === params.perPage) {
      if (consumedAllInBatch && batch.length < 100) {
        exhausted = true;
      }
      break;
    }

    if (batch.length < 100) {
      exhausted = true;
      nextRestPage = currentRestPage + 1;
      nextOffset = 0;
      break;
    }

    currentRestPage += 1;
    currentOffset = 0;
    nextRestPage = currentRestPage;
    nextOffset = 0;
  }

  const continuationAvailable = !exhausted && (collected.length === params.perPage || pagesFetched >= REST_BATCH_PAGE_BUDGET);
  const nextCursor = continuationAvailable
    ? `rest:${nextRestPage}:${nextOffset}:${logicalPage + 1}`
    : null;

  return {
    items: collected,
    page: logicalPage,
    perPage: params.perPage,
    hasNextPage: continuationAvailable,
    hasPrevPage: Boolean(params.cursor) || logicalPage > 1,
    nextCursor,
    prevCursor: null,
    continuationAvailable,
    totalCount: null,
    searchLimited: false,
    issuesEnabled: true,
    source: "rest",
  };
}

export async function getIssuesList(params: IssueQueryParams): Promise<IssueListResponse> {
  const metadata = await getVerifiedPublicMetadata(params.repository, params.forceRefresh);
  const fullName = metadata.full_name || params.repository;
  const state = params.state ?? "open";
  const sort = params.sort ?? "created";
  const direction = params.direction ?? "desc";
  const page = Math.max(1, params.page ?? 1);
  const cursor = params.cursor?.trim() || undefined;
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
      nextCursor: null,
      prevCursor: null,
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
    cursor: cursor ?? null,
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
              nextCursor: null,
              prevCursor: null,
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
            nextCursor: null,
            prevCursor: null,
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
              nextCursor: null,
              prevCursor: null,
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
          nextCursor: null,
          prevCursor: null,
          totalCount: result.total_count,
          searchLimited: result.total_count > 1000 || Boolean(result.incomplete_results),
          issuesEnabled: true,
          source: "search",
        };
      }

      // 3. Unfiltered repository browsing:
      // Use GraphQL repository.issues cursor pagination when authenticated;
      // otherwise use continuation-based REST pagination without artificial 600-record caps.
      const useGraphQL = hasAnyGitHubToken() && (!cursor || !cursor.startsWith("rest:"));
      if (useGraphQL) {
        try {
          return await getIssuesViaGraphQL({
            fullName,
            state,
            sort,
            direction,
            page,
            perPage,
            cursor,
          });
        } catch (err) {
          if (err instanceof GitHubApiError && (err.status === 400 || err.status === 401 || err.status === 404)) {
            throw err;
          }
          // Fall back to REST continuation if GraphQL endpoint is temporarily unavailable
        }
      }

      return getIssuesViaRestContinuation({
        fullName,
        state,
        sort,
        direction,
        page,
        perPage,
        cursor,
      });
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
