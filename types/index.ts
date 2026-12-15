export * from "./issues";

export interface RepositoryMetadata {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  description: string | null;
  private?: boolean;
  visibility?: string;
  has_issues?: boolean;
  stargazers_count: number;
  forks_count: number;
  watchers_count: number;
  subscribers_count?: number;
  open_issues_count: number;
  language: string | null;
  license: { name: string; spdx_id: string | null } | null;
  created_at: string;
  updated_at: string;
  default_branch: string;
  owner: { login: string; avatar_url: string; html_url: string };
}

export interface WeeklyActivity {
  week: number;
  total: number;
  days: number[];
}

export interface MonthlyTrend {
  month: string;
  created: number;
  resolved: number;
}

export interface ContributorActivity {
  month: string;
  active: number;
  new: number;
}

export interface Contributor {
  login: string;
  avatar_url: string;
  html_url: string;
  contributions: number;
}

export interface Release {
  id: number;
  name: string | null;
  tag_name: string;
  html_url: string;
  published_at: string | null;
  draft: boolean;
  prerelease: boolean;
  body?: string | null;
}

export interface StarterIssue {
  number: number;
  title: string;
  html_url: string;
  labels: string[];
  comments: number;
  created_at: string;
}

export interface RepositoryAnalysis {
  repository: RepositoryMetadata;
  activity: {
    weekly: WeeklyActivity[];
    participation: { owner: number[]; all: number[] } | null;
    contributorActivity: ContributorActivity[];
    coverage: "complete" | "partial" | "pending" | "empty" | "rate_limited" | "failed" | "unavailable";
  };
  issues: {
    sampled: number;
    open: number;
    closed: number;
    unanswered: number;
    averageFirstResponseHours: number | null;
    medianFirstResponseHours: number | null;
    averageClosingDays: number | null;
    medianClosingDays: number | null;
    responses: number;
    responseOutcomes: {
      sampled: number;
      replied: number;
      confirmedNoReply: number;
      incomplete: number;
    };
    responseSamplingMethod: "issue-specific-v1";
    starterIssues?: StarterIssue[];
    trend: MonthlyTrend[];
    coverage: "sampled" | "empty" | "pending" | "rate_limited" | "failed" | "unavailable";
  };
  pulls: {
    sampled: number;
    open: number;
    closed: number;
    merged: number;
    medianMergeHours?: number | null;
    mergeRatePct?: number | null;
    trend: MonthlyTrend[];
    coverage: "sampled" | "empty" | "pending" | "rate_limited" | "failed" | "unavailable";
  };
  contributors: {
    totalSampled: number;
    top: Contributor[];
    busFactor50?: number | null;
    topSharePct?: number | null;
    coverage: "top-100" | "empty" | "pending" | "rate_limited" | "failed" | "unavailable";
  };
  releases: {
    items: Release[];
    totalSampled: number;
    latest: Release | null;
    monthly: { month: string; count: number }[];
    coverage: "sampled" | "empty" | "pending" | "rate_limited" | "failed" | "unavailable";
  };
  analyzedAt: string;
  cache: { source: "fresh" | "memory"; expiresAt: string };
}

export interface MetricScore {
  key: string;
  label: string;
  score: number | null;
  weight: number;
  explanation: string;
}

export interface HealthScore {
  score: number | null;
  coverage: number;
  metrics: MetricScore[];
}

export type ArchitectureLayerId = "ui" | "api" | "core" | "data" | "tests" | "infra";

export interface ArchitectureNode {
  id: ArchitectureLayerId;
  label: string;
  subtitle: string;
  fileCount: number;
  directories: { name: string; count: number }[];
  sampleFiles: string[];
  tier: number;
}

export interface ArchitectureEdge {
  from: ArchitectureLayerId;
  to: ArchitectureLayerId;
  label: string;
}

export interface ArchitectureImportEdge {
  from: string;
  to: string;
}

export interface ManifestSummary {
  name: string | null;
  version: string | null;
  dependencyCount: number;
  devDependencyCount: number;
  topDependencies: { name: string; version: string }[];
  scripts: string[];
}

export interface ContributorReadiness {
  contributing: boolean;
  codeOfConduct: boolean;
  security: boolean;
  issueTemplates: boolean;
  license: boolean;
}

export interface RepositoryArchitecture {
  repository: string;
  defaultBranch: string;
  totalFiles: number;
  truncated: boolean;
  stack: string[];
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
  imports?: ArchitectureImportEdge[];
  manifest?: ManifestSummary | null;
  readiness?: ContributorReadiness;
  topDirectories: { name: string; count: number }[];
  mermaid: string;
}

export * from "./architecture";
