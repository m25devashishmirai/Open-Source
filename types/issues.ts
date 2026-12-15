export interface IssueUser {
  login: string;
  avatarUrl: string;
  htmlUrl: string;
  type?: string;
}

export interface IssueLabel {
  name: string;
  color: string;
  description?: string | null;
}

export interface IssueMilestone {
  number: number;
  title: string;
  state: "open" | "closed";
}

export interface IssueLinkedPull {
  number: number;
  title: string;
  state: "open" | "closed";
  merged: boolean;
  htmlUrl: string;
}

export interface IssueSummary {
  number: number;
  title: string;
  state: "open" | "closed";
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
  commentsCount: number;
  author: IssueUser | null;
  assignees: IssueUser[];
  labels: IssueLabel[];
  milestone: IssueMilestone | null;
  bodyPreview: string;
}

export interface IssueDetail extends IssueSummary {
  body: string;
  stateReason?: string | null;
  authorAssociation?: string | null;
  linkedPulls: IssueLinkedPull[];
}

export interface IssueComment {
  id: number;
  body: string;
  createdAt: string;
  updatedAt: string;
  htmlUrl: string;
  author: IssueUser | null;
  authorAssociation: string;
}

export interface IssueCommentsResponse {
  items: IssueComment[];
  page: number;
  perPage: number;
  hasNextPage: boolean;
  totalComments: number;
  cacheSource: "fresh" | "memory";
}

export interface IssueCountsSummary {
  openCount: number | null;
  closedCount: number | null;
  goodFirstIssueCount: number | null;
  helpWantedCount: number | null;
  issuesEnabled: boolean;
  unavailableReason?: string;
  cacheSource: "fresh" | "memory";
}

export interface IssueListResponse {
  items: IssueSummary[];
  page: number;
  perPage: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
  nextCursor: string | null;
  prevCursor: string | null;
  continuationAvailable?: boolean;
  totalCount: number | null;
  searchLimited: boolean;
  issuesEnabled: boolean;
  source: "graphql" | "rest" | "search" | "direct";
  cacheSource: "fresh" | "memory";
}

export interface SourceExcerpt {
  path: string;
  language: string;
  startLine: number;
  endLine: number;
  snippet: string;
  githubUrl: string;
  matchReason: "explicit_path" | "symbol_match" | "linked_pr" | "related_test" | "manifest";
  truncated: boolean;
}

export interface IssueSourceContext {
  repository: string;
  defaultBranch: string;
  commitSha: string;
  truncatedTree: boolean;
  testCommandHint: string | null;
  files: SourceExcerpt[];
  cacheSource: "fresh" | "memory";
}
