import { getOrSet } from "@/lib/cache/memory";
import { assertPublicRepository } from "@/lib/github/analyze";
import { getRequestTokenScope, githubRequest } from "@/lib/github/client";
import type {
  ArchitectureEdge,
  ArchitectureImportEdge,
  ArchitectureLayerId,
  ArchitectureNode,
  ContributorReadiness,
  ManifestSummary,
  RepositoryArchitecture,
  RepositoryMetadata,
} from "@/types";

interface GitTreeResponse {
  sha: string;
  truncated: boolean;
  tree: { path: string; type: "blob" | "tree" }[];
}

interface LayerDefinition {
  id: ArchitectureLayerId;
  label: string;
  tier: number;
  matches: (path: string) => boolean;
}

const layerDefinitions: LayerDefinition[] = [
  {
    id: "api",
    label: "API & Routing",
    tier: 1,
    matches: (p) =>
      /^(src\/)?(app\/api|pages\/api|api|routes|controllers|endpoints|server)\//i.test(p),
  },
  {
    id: "tests",
    label: "Test Suite",
    tier: 4,
    matches: (p) =>
      /^(tests?|e2e|__tests__|spec)\//i.test(p) || /\.(test|spec)\.[jt]sx?$/i.test(p),
  },
  {
    id: "infra",
    label: "CI & Config",
    tier: 5,
    matches: (p) =>
      /^\.github\/workflows\//i.test(p) ||
      /^(dockerfile|docker-compose|package\.json|tsconfig\.json|next\.config\.|vite\.config\.|tailwind\.config\.|playwright\.config\.|vitest\.config\.|pyproject\.toml|cargo\.toml|go\.mod)/i.test(
        p,
      ),
  },
  {
    id: "data",
    label: "Data & Models",
    tier: 3,
    matches: (p) =>
      /^(src\/)?(models?|schemas?|prisma|db|database|migrations?|types?|entities|store)\//i.test(
        p,
      ),
  },
  {
    id: "ui",
    label: "UI & Pages",
    tier: 0,
    matches: (p) =>
      /^(src\/)?(app|pages|components|views|screens|ui|styles)\//i.test(p) &&
      !/^(src\/)?(app\/api|pages\/api)\//i.test(p),
  },
  {
    id: "core",
    label: "Core Logic & Lib",
    tier: 2,
    matches: (p) =>
      /^(src|lib|core|services|utils|helpers|hooks|modules|packages)\//i.test(p),
  },
];

function detectStack(paths: string[]): string[] {
  const lower = paths.map((p) => p.toLowerCase());
  const has = (pattern: RegExp) => lower.some((p) => pattern.test(p));
  const stack: string[] = [];

  if (has(/\.tsx?$/)) stack.push("TypeScript");
  else if (has(/\.jsx?$/)) stack.push("JavaScript");
  if (has(/next\.config\./)) stack.push("Next.js");
  if (has(/\.tsx$|\.jsx$/)) stack.push("React");
  if (has(/tailwind\.config\./)) stack.push("Tailwind CSS");
  if (has(/vitest\.config\./)) stack.push("Vitest");
  if (has(/playwright\.config\./)) stack.push("Playwright");
  if (has(/\.github\/workflows\//)) stack.push("GitHub Actions");
  if (has(/dockerfile|docker-compose/)) stack.push("Docker");
  if (has(/\.py$/)) stack.push("Python");
  if (has(/cargo\.toml|\.rs$/)) stack.push("Rust");
  if (has(/go\.mod|\.go$/)) stack.push("Go");

  return stack.slice(0, 7);
}

function buildEdges(present: Set<ArchitectureLayerId>): ArchitectureEdge[] {
  const candidates: ArchitectureEdge[] = [
    { from: "ui", to: "api", label: "HTTP / API calls" },
    { from: "ui", to: "core", label: "Shared hooks & utils" },
    { from: "api", to: "core", label: "Business logic" },
    { from: "api", to: "data", label: "Validation & queries" },
    { from: "core", to: "data", label: "Models & state" },
    { from: "tests", to: "core", label: "Unit tests" },
    { from: "tests", to: "ui", label: "E2E / UI tests" },
    { from: "infra", to: "tests", label: "CI checks" },
  ];
  return candidates.filter((edge) => present.has(edge.from) && present.has(edge.to));
}

function buildMermaid(
  nodes: ArchitectureNode[],
  edges: ArchitectureEdge[],
): string {
  const lines = ["flowchart LR"];
  for (const node of nodes) {
    const safeLabel = `${node.label} (${node.fileCount} files)`;
    lines.push(`  ${node.id}["${safeLabel}"]`);
  }
  for (const edge of edges) {
    lines.push(`  ${edge.from} -->|${edge.label}| ${edge.to}`);
  }
  return lines.join("\n");
}

function detectReadiness(paths: string[]): ContributorReadiness {
  const has = (pattern: RegExp) => paths.some((p) => pattern.test(p));
  return {
    contributing: has(/^(docs\/|\.github\/)?contributing(\.md|\.txt)?$/i),
    codeOfConduct: has(/^(docs\/|\.github\/)?code_of_conduct(\.md|\.txt)?$/i),
    security: has(/^(docs\/|\.github\/)?security(\.md|\.txt)?$/i),
    issueTemplates: has(/^\.github\/issue_template/i),
    license: has(/^license(\..+)?$/i),
  };
}

export function buildArchitectureGraph(
  repository: string,
  defaultBranch: string,
  blobPaths: string[],
  truncated: boolean,
): RepositoryArchitecture {
  const layerFiles = new Map<ArchitectureLayerId, string[]>();
  const topDirCounts = new Map<string, number>();

  for (const path of blobPaths) {
    const topDir = path.includes("/") ? path.split("/")[0] : "(root)";
    topDirCounts.set(topDir, (topDirCounts.get(topDir) ?? 0) + 1);

    for (const def of layerDefinitions) {
      if (def.matches(path)) {
        const list = layerFiles.get(def.id) ?? [];
        list.push(path);
        layerFiles.set(def.id, list);
        break;
      }
    }
  }

  const nodes: ArchitectureNode[] = [];
  for (const def of layerDefinitions) {
    const files = layerFiles.get(def.id) ?? [];
    if (!files.length) continue;

    const dirCounts = new Map<string, number>();
    for (const file of files) {
      const parts = file.split("/");
      const dir = parts.length >= 2 ? `${parts[0]}/${parts[1]}` : parts[0];
      dirCounts.set(dir, (dirCounts.get(dir) ?? 0) + 1);
    }

    const directories = [...dirCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, count]) => ({ name, count }));

    nodes.push({
      id: def.id,
      label: def.label,
      subtitle: directories
        .slice(0, 2)
        .map((d) => d.name)
        .join(", "),
      fileCount: files.length,
      directories,
      sampleFiles: files.slice(0, 6),
      tier: def.tier,
    });
  }

  nodes.sort((a, b) => a.tier - b.tier);
  const present = new Set(nodes.map((node) => node.id));
  const edges = buildEdges(present);

  const topDirectories = [...topDirCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, count]) => ({ name, count }));

  return {
    repository,
    defaultBranch,
    totalFiles: blobPaths.length,
    truncated,
    stack: detectStack(blobPaths),
    nodes,
    edges,
    readiness: detectReadiness(blobPaths),
    topDirectories,
    mermaid: buildMermaid(nodes, edges),
  };
}

const RESOLVE_EXTS = ["", ".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.tsx", "/index.js", "/index.jsx"];

function normalizePosix(parts: string[]): string {
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return stack.join("/");
}

function resolveImportPath(
  fromFile: string,
  specifier: string,
  knownPaths: Set<string>,
): string | null {
  let base: string | null = null;
  if (specifier.startsWith("@/")) {
    base = specifier.slice(2);
  } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
    const dirParts = fromFile.split("/").slice(0, -1);
    base = normalizePosix([...dirParts, ...specifier.split("/")]);
  }
  if (!base) return null;

  for (const ext of RESOLVE_EXTS) {
    const candidate = `${base}${ext}`;
    if (knownPaths.has(candidate)) return candidate;
  }
  return null;
}

export function extractImports(
  filePath: string,
  content: string,
  knownPaths: Set<string>,
): string[] {
  const specifiers = new Set<string>();
  const patterns = [
    /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /(?:import|require)\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of content.matchAll(pattern)) {
      if (match[1]) specifiers.add(match[1]);
    }
  }

  const resolved = new Set<string>();
  for (const spec of specifiers) {
    const target = resolveImportPath(filePath, spec, knownPaths);
    if (target && target !== filePath) resolved.add(target);
  }
  return [...resolved];
}

export function parsePackageManifest(rawJson: string): ManifestSummary | null {
  try {
    const parsed = JSON.parse(rawJson) as {
      name?: unknown;
      version?: unknown;
      dependencies?: Record<string, unknown>;
      devDependencies?: Record<string, unknown>;
      scripts?: Record<string, unknown>;
    };
    if (!parsed || typeof parsed !== "object") return null;
    const deps = parsed.dependencies && typeof parsed.dependencies === "object" ? parsed.dependencies : {};
    const devDeps =
      parsed.devDependencies && typeof parsed.devDependencies === "object" ? parsed.devDependencies : {};
    const scripts = parsed.scripts && typeof parsed.scripts === "object" ? Object.keys(parsed.scripts) : [];

    return {
      name: typeof parsed.name === "string" ? parsed.name : null,
      version: typeof parsed.version === "string" ? parsed.version : null,
      dependencyCount: Object.keys(deps).length,
      devDependencyCount: Object.keys(devDeps).length,
      topDependencies: Object.entries(deps)
        .filter(([, v]) => typeof v === "string")
        .slice(0, 8)
        .map(([name, version]) => ({ name, version: String(version) })),
      scripts: scripts.slice(0, 8),
    };
  } catch {
    return null;
  }
}

function selectSourceFilesForImportGraph(blobPaths: string[]): string[] {
  const candidates = blobPaths.filter(
    (p) =>
      /\.(tsx?|jsx?)$/i.test(p) &&
      !/\.(test|spec|d)\.[jt]sx?$/i.test(p) &&
      !p.includes("__tests__") &&
      !p.includes("__snapshots__"),
  );
  const prioritized = candidates.sort((a, b) => {
    const score = (p: string) =>
      /(page|layout|index|main|dashboard|route)\.(tsx?|jsx?)$/i.test(p) ? 0 : p.split("/").length;
    return score(a) - score(b);
  });
  return prioritized.slice(0, 6);
}

async function fetchRawRepoFile(
  repository: string,
  filePath: string,
  branch: string,
): Promise<string | null> {
  try {
    const encodedPath = filePath.split("/").map(encodeURIComponent).join("/");
    const data = await githubRequest<{ content?: string; encoding?: string }>(
      `/repos/${repository}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`,
    );
    if (typeof data.content === "string" && data.encoding === "base64") {
      return Buffer.from(data.content, "base64").toString("utf8");
    }
    return null;
  } catch {
    return null;
  }
}

export async function getRepositoryArchitecture(
  repository: string,
  defaultBranchHint?: string,
): Promise<RepositoryArchitecture> {
  const scope = getRequestTokenScope();
  const normalized = repository.toLowerCase();
  const cacheKey = `arch:v3:${scope}:${normalized}`;
  const cached = await getOrSet(cacheKey, 3600, async () => {
    const repoMetadata = await githubRequest<RepositoryMetadata>(`/repos/${repository}`);
    assertPublicRepository(repoMetadata);
    const branch = defaultBranchHint || repoMetadata.default_branch || "main";

    const tree = await githubRequest<GitTreeResponse>(
      `/repos/${repository}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    );

    const blobPaths = (tree.tree ?? [])
      .filter((entry) => entry.type === "blob")
      .map((entry) => entry.path);
    const knownPaths = new Set(blobPaths);

    const hasPackageJson = knownPaths.has("package.json");
    const filesToInspect = selectSourceFilesForImportGraph(blobPaths);

    const [rawManifest, ...rawSources] = await Promise.all([
      hasPackageJson ? fetchRawRepoFile(repository, "package.json", branch) : Promise.resolve(null),
      ...filesToInspect.map((file) => fetchRawRepoFile(repository, file, branch)),
    ]);

    const imports: ArchitectureImportEdge[] = [];
    filesToInspect.forEach((file, index) => {
      const content = rawSources[index];
      if (!content) return;
      for (const target of extractImports(file, content, knownPaths)) {
        imports.push({ from: file, to: target });
      }
    });

    const graph = buildArchitectureGraph(repository, branch, blobPaths, Boolean(tree.truncated));
    return {
      ...graph,
      imports: imports.slice(0, 18),
      manifest: rawManifest ? parsePackageManifest(rawManifest) : null,
    };
  });

  return cached.value;
}
