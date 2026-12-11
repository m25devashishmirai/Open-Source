import { getOrSet } from "@/lib/cache/memory";
import { githubRequest } from "@/lib/github/client";
import type {
  ArchitectureEdge,
  ArchitectureLayerId,
  ArchitectureNode,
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
    topDirectories,
    mermaid: buildMermaid(nodes, edges),
  };
}

export async function getRepositoryArchitecture(
  repository: string,
  defaultBranchHint?: string,
): Promise<RepositoryArchitecture> {
  const cacheKey = `arch:v1:${repository}`;
  const cached = await getOrSet(cacheKey, 3600, async () => {
    const branch =
      defaultBranchHint ||
      (await githubRequest<RepositoryMetadata>(`/repos/${repository}`)).default_branch ||
      "main";

    const tree = await githubRequest<GitTreeResponse>(
      `/repos/${repository}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    );

    const blobPaths = (tree.tree ?? [])
      .filter((entry) => entry.type === "blob")
      .map((entry) => entry.path);

    return buildArchitectureGraph(repository, branch, blobPaths, Boolean(tree.truncated));
  });

  return cached.value;
}
