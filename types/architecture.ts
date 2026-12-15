export type ArchitectureEvidenceLevel = "verified" | "documented" | "inferred" | "external";

export type ArchitectureSemanticCategory =
  | "primary"
  | "api"
  | "data"
  | "infra"
  | "ui"
  | "external";

export type ArchitectureEdgeType =
  | "request"
  | "data"
  | "import"
  | "control"
  | "event"
  | "build"
  | "external";

export interface ArchitectureFileRef {
  path: string;
  startLine?: number;
  endLine?: number;
  symbol?: string;
}

export interface ArchitectureGroup {
  id: string;
  label: string;
  description: string;
  category: ArchitectureSemanticCategory;
  order?: number;
}

export interface ArchitectureComponentNode {
  id: string;
  groupId: string;
  label: string;
  description: string;
  responsibilities: string[];
  category: ArchitectureSemanticCategory;
  type: "component" | "entrypoint" | "external" | "storage";
  files: ArchitectureFileRef[];
  directories: string[];
  keyFunctions?: string[];
  technologies?: string[];
  childCount?: number;
  evidence: ArchitectureEvidenceLevel;
}

export interface ArchitectureComponentEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  type: ArchitectureEdgeType;
  evidence: ArchitectureEvidenceLevel;
}

export interface ArchitectureEntryPoint {
  label: string;
  path: string;
  description: string;
}

export interface ArchitectureCoverage {
  inspectedFiles: number;
  totalFiles: number;
  truncatedTree: boolean;
  sourceMode: "gemini" | "deterministic";
  note: string;
}

export interface SystemDiagramData {
  repository: string;
  branch: string;
  commitSha: string;
  overview: string;
  detailedOverview: string;
  pattern: string;
  technologies: string[];
  entryPoints: ArchitectureEntryPoint[];
  groups: ArchitectureGroup[];
  nodes: ArchitectureComponentNode[];
  edges: ArchitectureComponentEdge[];
  coverage: ArchitectureCoverage;
  mermaid: string;
  generatedAt: string;
  schemaVersion: number;
}

export interface SystemArchitectureApiResponse {
  architecture: import("./index").RepositoryArchitecture;
  system: SystemDiagramData;
  treePaths: string[];
  githubRequests: number;
  durationMs: number;
}

export interface ArchitectureFilePreview {
  repository: string;
  path: string;
  ref: string;
  language: string;
  size: number;
  lines: number;
  truncated: boolean;
  binary: boolean;
  content: string;
}

export interface ArchitectureIssueHighlight {
  issueNumber: number;
  issueTitle: string;
  exactNodeIds: string[];
  inferredNodeIds: string[];
  matchedFiles: string[];
  relatedTestFiles: string[];
}
