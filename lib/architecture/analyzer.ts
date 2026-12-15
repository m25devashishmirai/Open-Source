import { getOrSet } from "@/lib/cache/memory";
import { assertPublicRepository } from "@/lib/github/analyze";
import { getRequestTokenScope, githubRequest } from "@/lib/github/client";
import {
  buildArchitectureGraph,
  extractImports,
  parsePackageManifest,
} from "@/lib/github/architecture";
import type { RepositoryMetadata } from "@/types";
import type {
  ArchitectureComponentEdge,
  ArchitectureComponentNode,
  ArchitectureEntryPoint,
  ArchitectureGroup,
  ArchitectureSemanticCategory,
  SystemArchitectureApiResponse,
  SystemDiagramData,
} from "@/types/architecture";
import {
  generateGeminiSystemArchitecture,
  type ArchitecturePromptContext,
} from "./gemini-architecture";
import {
  isExcludedArchitecturePath,
  validateAndRepairSystemArchitecture,
} from "./schema";

interface GitTreeResponse {
  sha: string;
  truncated: boolean;
  tree: { path: string; type: "blob" | "tree"; size?: number }[];
}

interface BranchResponse {
  name: string;
  commit: { sha: string };
}

interface DirectoryEntry {
  path: string;
  type: "file" | "dir";
}

const ENTRYPOINT_RE =
  /(^|\/)(main|index|app|server|cli|mod|lib)\.(tsx?|jsx?|py|go|rs|cc|cpp|c|java|kt)$|(^|\/)(app\/page|app\/layout|src\/main|src\/index|cmd\/[^/]+\/main\.go|asgi\.py|wsgi\.py|manage\.py|HttpSM\.h|EventSystem\.h)/i;

const MANIFEST_RE =
  /^(package\.json|tsconfig\.json|pyproject\.toml|requirements\.txt|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?|CMakeLists\.txt|Dockerfile|docker-compose\.ya?ml|pnpm-workspace\.yaml|lerna\.json|turbo\.json)$/i;

export function detectRepositoryTechnologies(paths: string[], rawPackageJson?: string | null): string[] {
  const lower = paths.map((p) => p.toLowerCase());
  const has = (re: RegExp) => lower.some((p) => re.test(p));
  const stack = new Set<string>();

  if (has(/\.tsx?$/)) stack.add("TypeScript");
  else if (has(/\.jsx?$/)) stack.add("JavaScript");
  if (has(/next\.config\./)) stack.add("Next.js");
  if (has(/\.tsx$|\.jsx$/)) stack.add("React");
  if (has(/vite\.config\./)) stack.add("Vite");
  if (has(/tailwind\.config\./)) stack.add("Tailwind CSS");
  if (has(/vitest\.config\./)) stack.add("Vitest");
  if (has(/playwright\.config\./)) stack.add("Playwright");
  if (has(/jest\.config\.|scripts\/jest/)) stack.add("Jest");
  if (has(/pyproject\.toml|requirements\.txt|\.py$/)) stack.add("Python");
  if (has(/fastapi/i) || (rawPackageJson && /fastapi/i.test(rawPackageJson))) stack.add("FastAPI");
  if (has(/go\.mod|\.go$/)) stack.add("Go");
  if (has(/cargo\.toml|\.rs$/)) stack.add("Rust");
  if (has(/cmakelists\.txt|\.(cc|cpp|cxx|hpp|hh)$/)) stack.add("C++");
  if (has(/\.(c|h)$/) && !stack.has("C++")) stack.add("C");
  if (has(/pom\.xml|build\.gradle|\.java$/)) stack.add("Java");
  if (has(/dockerfile|docker-compose/)) stack.add("Docker");
  if (has(/\.github\/workflows\//)) stack.add("GitHub Actions");

  if (rawPackageJson) {
    if (/"@xyflow\/react"/.test(rawPackageJson)) stack.add("React Flow");
    if (/"elkjs"/.test(rawPackageJson)) stack.add("ELK.js");
    if (/"@google\/genai"/.test(rawPackageJson)) stack.add("Gemini AI");
    if (/"zod"/.test(rawPackageJson)) stack.add("Zod");
  }

  return [...stack].slice(0, 10);
}

export function detectEntryPoints(paths: string[], mainField?: string | null): ArchitectureEntryPoint[] {
  const results: ArchitectureEntryPoint[] = [];
  const seen = new Set<string>();

  if (mainField && paths.includes(mainField)) {
    seen.add(mainField);
    results.push({
      label: "Package entry",
      path: mainField,
      description: "Primary module entry declared in package.json.",
    });
  }

  const candidates = paths
    .filter((p) => !isExcludedArchitecturePath(p) && ENTRYPOINT_RE.test(p))
    .sort((a, b) => a.split("/").length - b.split("/").length || a.length - b.length);

  for (const path of candidates) {
    if (seen.has(path)) continue;
    seen.add(path);
    const file = path.split("/").pop() ?? path;
    const dir = path.includes("/") ? path.split("/").slice(0, -1).join("/") : "root";
    results.push({
      label: file,
      path,
      description: `Entry / bootstrap module in ${dir}.`,
    });
    if (results.length >= 6) break;
  }

  return results;
}

function classifyGroupCategory(name: string): ArchitectureSemanticCategory {
  const lower = name.toLowerCase();
  if (/(^|\/)(app|pages|components|views|screens|ui|web|frontend|styles|client)/.test(lower)) return "ui";
  if (/(^|\/)(api|routes|controllers|endpoints|server|proxy|http|net|rpc|grpc|gateway)/.test(lower)) return "api";
  if (/(^|\/)(db|database|data|models|schemas|cache|storage|iocore\/cache|store|hostdb|sql)/.test(lower)) return "data";
  if (/(^|\/)(\.github|docker|ci|infra|build|cmake|scripts|tools|config|tests?|e2e|spec)/.test(lower)) return "infra";
  return "primary";
}

function humanizeGroupLabel(rawDir: string): string {
  const clean = rawDir.replace(/^\.+/, "").replace(/[_-]+/g, " ").trim();
  if (!clean || clean === "(root)") return "Root & Configuration";
  const map: Record<string, string> = {
    app: "Application & Routes",
    "app/api": "API Endpoints",
    components: "UI Components",
    lib: "Core Libraries",
    src: "Core Source",
    packages: "Workspace Packages",
    proxy: "Proxy Core",
    iocore: "I/O Core Runtime",
    include: "Public Headers & APIs",
    plugins: "Plugin System",
    tests: "Test Suite",
    test: "Test Suite",
    e2e: "End-to-End Tests",
    tools: "CLI & Tooling",
    scripts: "Build & Automation",
    docs: "Documentation",
    "github/workflows": "CI/CD Pipelines",
  };
  if (map[rawDir.toLowerCase()]) return map[rawDir.toLowerCase()];
  return clean
    .split("/")
    .map((seg) => seg.charAt(0).toUpperCase() + seg.slice(1))
    .join(" / ");
}

function extractMultiLangImports(filePath: string, content: string, knownPaths: Set<string>): string[] {
  if (/\.(tsx?|jsx?|mjs|cjs)$/i.test(filePath)) {
    return extractImports(filePath, content, knownPaths);
  }
  const resolved = new Set<string>();
  // C/C++ #include "..."
  for (const match of content.matchAll(/#include\s+"([^"]+)"/g)) {
    const inc = match[1];
    if (!inc) continue;
    const hit = [...knownPaths].find((p) => p === inc || p.endsWith(`/${inc}`));
    if (hit && hit !== filePath) resolved.add(hit);
  }
  // Python relative/local imports
  for (const match of content.matchAll(/^\s*(?:from|import)\s+([a-zA-Z0-9_.]+)/gm)) {
    const mod = match[1]?.replace(/^\.+/, "").replace(/\./g, "/");
    if (!mod) continue;
    const hit = [...knownPaths].find(
      (p) => p === `${mod}.py` || p === `${mod}/__init__.py` || p.endsWith(`/${mod}.py`),
    );
    if (hit && hit !== filePath) resolved.add(hit);
  }
  return [...resolved];
}

export function buildDeterministicSystemArchitecture(params: {
  repository: string;
  description: string;
  branch: string;
  commitSha: string;
  blobPaths: string[];
  truncatedTree: boolean;
  technologies: string[];
  entryPoints: ArchitectureEntryPoint[];
  verifiedImports: { from: string; to: string }[];
  inspectedFiles: number;
  readmeSummary?: string;
}): SystemDiagramData {
  const {
    repository,
    description,
    branch,
    commitSha,
    blobPaths,
    truncatedTree,
    technologies,
    entryPoints,
    verifiedImports,
    inspectedFiles,
    readmeSummary,
  } = params;

  const usablePaths = blobPaths.filter((p) => !isExcludedArchitecturePath(p));
  const knownPaths = new Set(usablePaths);

  if (usablePaths.length === 0) {
    return {
      repository,
      branch,
      commitSha,
      overview: `${repository} currently has no inspectable source files on branch ${branch}. Add source modules or a README to generate a subsystem diagram.`,
      detailedOverview: `No non-binary, non-excluded files were found in ${repository}@${commitSha.slice(0, 7)}.`,
      pattern: "Empty repository",
      technologies,
      entryPoints: [],
      groups: [
        {
          id: "empty_repo",
          label: "Repository Root",
          description: "No source files detected yet.",
          category: "infra",
          order: 0,
        },
      ],
      nodes: [
        {
          id: "empty_placeholder",
          groupId: "empty_repo",
          label: repository,
          description: "Repository contains no inspectable source files.",
          responsibilities: ["Awaiting initial source commits"],
          category: "infra",
          type: "component",
          files: [],
          directories: [],
          evidence: "verified",
        },
      ],
      edges: [],
      coverage: {
        inspectedFiles,
        totalFiles: blobPaths.length,
        truncatedTree,
        sourceMode: "deterministic",
        note: "Empty repository or no inspectable source files.",
      },
      mermaid: `flowchart TD\n  subgraph group_empty["Repository Root"]\n    node_empty["${repository} (empty)"]\n  end`,
      generatedAt: new Date().toISOString(),
      schemaVersion: 1,
    };
  }

  // Group files by top-level directory, splitting large top-level dirs (src/, packages/, lib/, iocore/, proxy/, app/) into second-level modules
  const bucketFiles = new Map<string, string[]>();
  const topCounts = new Map<string, number>();
  for (const path of usablePaths) {
    const top = path.includes("/") ? path.split("/")[0] : "(root)";
    topCounts.set(top, (topCounts.get(top) ?? 0) + 1);
  }

  const splitRoots = new Set(["src", "packages", "lib", "app", "iocore", "proxy", "include", "crates", "cmd", "internal", "services", "modules"]);

  for (const path of usablePaths) {
    const parts = path.split("/");
    let bucket = parts.length === 1 ? "(root)" : parts[0];
    if (parts.length >= 3 && (splitRoots.has(parts[0].toLowerCase()) || (topCounts.get(parts[0]) ?? 0) > 40)) {
      bucket = `${parts[0]}/${parts[1]}`;
    } else if (parts[0] === "app" && parts[1] === "api") {
      bucket = "app/api";
    }
    const list = bucketFiles.get(bucket) ?? [];
    list.push(path);
    bucketFiles.set(bucket, list);
  }

  // Group buckets into 4-8 subsystem groups by top-level domain or semantic category
  const groupBuckets = new Map<string, { label: string; category: ArchitectureSemanticCategory; buckets: [string, string[]][] }>();

  const sortedBuckets = [...bucketFiles.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 24);

  for (const [bucket, files] of sortedBuckets) {
    const top = bucket.includes("/") ? bucket.split("/")[0] : bucket;
    const category = classifyGroupCategory(bucket);
    const groupKey = splitRoots.has(top.toLowerCase()) ? `grp_${top}` : `cat_${category}`;
    const groupLabel = splitRoots.has(top.toLowerCase())
      ? humanizeGroupLabel(top)
      : category === "ui"
        ? "User Interface & Presentation"
        : category === "api"
          ? "API & Request Handling"
          : category === "data"
            ? "Data, Cache & Storage"
            : category === "infra"
              ? "Testing, Build & CI"
              : "Core Modules";

    const existing = groupBuckets.get(groupKey) ?? {
      label: groupLabel,
      category,
      buckets: [],
    };
    existing.buckets.push([bucket, files]);
    groupBuckets.set(groupKey, existing);
  }

  const groups: ArchitectureGroup[] = [];
  const nodes: ArchitectureComponentNode[] = [];
  const fileToNodeId = new Map<string, string>();
  const bucketToNodeId = new Map<string, string>();

  let gOrder = 0;
  for (const [rawGid, gInfo] of [...groupBuckets.entries()].slice(0, 8)) {
    const groupId = rawGid.toLowerCase().replace(/[^a-z0-9_]+/g, "_");
    groups.push({
      id: groupId,
      label: gInfo.label,
      description: `${gInfo.buckets.length} module(s) across ${gInfo.buckets.reduce((s, [, f]) => s + f.length, 0)} files.`,
      category: gInfo.category,
      order: gOrder++,
    });

    for (const [bucket, files] of gInfo.buckets.slice(0, 5)) {
      const nodeId = `mod_${bucket.toLowerCase().replace(/[^a-z0-9_]+/g, "_")}`;
      const hasEntry = entryPoints.some((ep) => files.includes(ep.path));
      const sampleFiles = files
        .slice()
        .sort((a, b) => {
          const aEntry = ENTRYPOINT_RE.test(a) ? 0 : 1;
          const bEntry = ENTRYPOINT_RE.test(b) ? 0 : 1;
          return aEntry - bEntry || a.split("/").length - b.split("/").length;
        })
        .slice(0, 6);

      for (const f of files) fileToNodeId.set(f, nodeId);
      bucketToNodeId.set(bucket, nodeId);

      nodes.push({
        id: nodeId,
        groupId,
        label: humanizeGroupLabel(bucket),
        description: `${files.length} source file(s) in ${bucket === "(root)" ? "repository root" : bucket}.`,
        responsibilities: [
          `Contains ${files.length} file(s) under ${bucket}`,
          ...(hasEntry ? ["Includes application entry point(s)"] : []),
        ],
        category: gInfo.category,
        type: hasEntry ? "entrypoint" : gInfo.category === "data" ? "storage" : "component",
        files: sampleFiles.map((path) => ({ path })),
        directories: bucket === "(root)" ? [] : [bucket],
        childCount: files.length,
        technologies: technologies.slice(0, 3),
        evidence: "verified",
      });
    }
  }

  // Build edges from verified imports first
  const edges: ArchitectureComponentEdge[] = [];
  const edgeSeen = new Set<string>();

  for (const imp of verifiedImports) {
    const src = fileToNodeId.get(imp.from);
    const tgt = fileToNodeId.get(imp.to);
    if (!src || !tgt || src === tgt) continue;
    const key = `${src}->${tgt}`;
    if (edgeSeen.has(key)) continue;
    edgeSeen.add(key);
    edges.push({
      id: `imp_${edges.length}`,
      source: src,
      target: tgt,
      label: "imports",
      type: "import",
      evidence: "verified",
    });
  }

  // Add inferred structural edges between categories when verified imports are sparse
  if (edges.length < 2 && nodes.length > 1) {
    const byCat = new Map<ArchitectureSemanticCategory, ArchitectureComponentNode[]>();
    for (const n of nodes) {
      const list = byCat.get(n.category) ?? [];
      list.push(n);
      byCat.set(n.category, list);
    }
    const flowPairs: [ArchitectureSemanticCategory, ArchitectureSemanticCategory, string][] = [
      ["ui", "api", "requests"],
      ["ui", "primary", "uses"],
      ["api", "primary", "invokes"],
      ["api", "data", "reads / caches"],
      ["primary", "data", "persists / queries"],
      ["infra", "primary", "builds & tests"],
    ];
    for (const [fromCat, toCat, label] of flowPairs) {
      const fromNode = byCat.get(fromCat)?.[0];
      const toNode = byCat.get(toCat)?.[0];
      if (!fromNode || !toNode || fromNode.id === toNode.id) continue;
      const key = `${fromNode.id}->${toNode.id}`;
      if (edgeSeen.has(key)) continue;
      edgeSeen.add(key);
      edges.push({
        id: `flow_${edges.length}`,
        source: fromNode.id,
        target: toNode.id,
        label,
        type: "control",
        evidence: "inferred",
      });
    }
  }

  const techText = technologies.slice(0, 4).join(", ") || "its primary stack";
  const descClean = description.trim();
  const descWithPeriod = descClean ? ` ${descClean}${/[.!?]$/.test(descClean) ? "" : "."}` : "";
  const entryText = entryPoints[0] ? ` Primary entry point starts at ${entryPoints[0].path}.` : "";
  const overview =
    `${repository} (${techText}) is organized into ${groups.length} functional subsystem groups spanning ${usablePaths.length} source files.${descWithPeriod}${entryText}`.trim();

  const validated = validateAndRepairSystemArchitecture(
    {
      overview,
      detailedOverview: readmeSummary
        ? `${overview}\n\nREADME context: ${readmeSummary}`
        : overview,
      pattern: technologies.includes("Next.js")
        ? "Next.js Full-Stack App Router"
        : technologies.includes("C++")
          ? "Modular C/C++ Systems Architecture"
          : "Modular Layered Architecture",
      entryPoints,
      groups,
      nodes,
      edges,
    },
    {
      repository,
      branch,
      commitSha,
      technologies,
      knownPaths,
      inspectedFiles,
      totalFiles: blobPaths.length,
      truncatedTree,
      sourceMode: "deterministic",
      coverageNote: truncatedTree
        ? `Structural analysis from bounded directory traversal (${usablePaths.length} inspectable files).`
        : `Structural analysis across ${usablePaths.length} repository files and ${verifiedImports.length} extracted import edges.`,
    },
  );

  return (
    validated ?? {
      repository,
      branch,
      commitSha,
      overview,
      detailedOverview: overview,
      pattern: "Modular Architecture",
      technologies,
      entryPoints,
      groups,
      nodes,
      edges,
      coverage: {
        inspectedFiles,
        totalFiles: blobPaths.length,
        truncatedTree,
        sourceMode: "deterministic",
        note: "Deterministic structural analysis.",
      },
      mermaid: "flowchart TD",
      generatedAt: new Date().toISOString(),
      schemaVersion: 1,
    }
  );
}

async function fetchRawFile(
  repository: string,
  filePath: string,
  ref: string,
): Promise<string | null> {
  try {
    const encodedPath = filePath.split("/").map(encodeURIComponent).join("/");
    const data = await githubRequest<{ content?: string; encoding?: string; size?: number }>(
      `/repos/${repository}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`,
    );
    if (typeof data.size === "number" && data.size > 160_000) return null;
    if (typeof data.content === "string" && data.encoding === "base64") {
      return Buffer.from(data.content, "base64").toString("utf8");
    }
    return null;
  } catch {
    return null;
  }
}

export async function getSystemArchitecture(params: {
  repository: string;
  branchHint?: string;
  forceRefresh?: boolean;
  skipAi?: boolean;
  signal?: AbortSignal;
}): Promise<SystemArchitectureApiResponse> {
  const startedAt = Date.now();
  let githubRequests = 0;
  const scope = getRequestTokenScope();
  const normalized = params.repository.toLowerCase();

  // Step 1: Repo metadata + public enforcement
  githubRequests += 1;
  const repoMetadata = await githubRequest<RepositoryMetadata>(`/repos/${params.repository}`);
  assertPublicRepository(repoMetadata);
  const branch = params.branchHint || repoMetadata.default_branch || "main";

  // Step 2: Resolve branch commit SHA for cache key & immutable links
  let commitSha = branch;
  try {
    githubRequests += 1;
    const branchInfo = await githubRequest<BranchResponse>(
      `/repos/${params.repository}/branches/${encodeURIComponent(branch)}`,
    );
    if (branchInfo?.commit?.sha) commitSha = branchInfo.commit.sha;
  } catch {
    // Fallback to branch name if branch endpoint fails
  }

  const aiModeKey = params.skipAi ? "det" : process.env.GEMINI_API_KEY?.trim() ? "ai" : "det";
  const cacheKey = `arch:system:v1:${scope}:${normalized}:${commitSha}:${aiModeKey}`;

  if (params.forceRefresh) {
    // Bypass cache by computing directly, still storing in cache via unique or refreshed flow
    return computeSystemArchitecture();
  }

  const cached = await getOrSet(cacheKey, 3600, computeSystemArchitecture);
  return {
    ...cached.value,
    githubRequests: cached.hit ? githubRequests : cached.value.githubRequests,
    durationMs: cached.hit ? Date.now() - startedAt : cached.value.durationMs,
  };

  async function computeSystemArchitecture(): Promise<SystemArchitectureApiResponse> {
    let blobPaths: string[] = [];
    let truncatedTree = false;

    try {
      githubRequests += 1;
      const tree = await githubRequest<GitTreeResponse>(
        `/repos/${params.repository}/git/trees/${encodeURIComponent(commitSha)}?recursive=1`,
      );
      truncatedTree = Boolean(tree.truncated);
      blobPaths = (tree.tree ?? [])
        .filter((e) => e.type === "blob" && !isExcludedArchitecturePath(e.path))
        .map((e) => e.path);
    } catch {
      // Empty repo (409) or missing tree
      blobPaths = [];
    }

    // Bounded directory traversal when GitHub truncates large monorepo trees
    if (truncatedTree && blobPaths.length > 0) {
      const topDirs = [...new Set(blobPaths.filter((p) => p.includes("/")).map((p) => p.split("/")[0]))]
        .filter((d) => !isExcludedArchitecturePath(d))
        .slice(0, 5);
      const extraBatches = await Promise.allSettled(
        topDirs.map(async (dir) => {
          githubRequests += 1;
          const entries = await githubRequest<DirectoryEntry[]>(
            `/repos/${params.repository}/contents/${encodeURIComponent(dir)}?ref=${encodeURIComponent(commitSha)}`,
          );
          return Array.isArray(entries)
            ? entries.filter((e) => e.type === "file" && !isExcludedArchitecturePath(e.path)).map((e) => e.path)
            : [];
        }),
      );
      const merged = new Set(blobPaths);
      for (const res of extraBatches) {
        if (res.status === "fulfilled") {
          for (const p of res.value) merged.add(p);
        }
      }
      blobPaths = [...merged];
    }

    const knownPaths = new Set(blobPaths);
    const readmePath = blobPaths.find((p) => /^readme(\.md|\.txt|\.rst)?$/i.test(p)) ?? null;
    const pkgPath = knownPaths.has("package.json") ? "package.json" : null;
    const candidateSourceFiles = blobPaths
      .filter((p) => /\.(tsx?|jsx?|py|go|rs|cc|cpp|h|hpp|java)$/i.test(p) && !/\.(test|spec|d)\./i.test(p))
      .sort((a, b) => {
        const aEntry = ENTRYPOINT_RE.test(a) ? 0 : 1;
        const bEntry = ENTRYPOINT_RE.test(b) ? 0 : 1;
        return aEntry - bEntry || a.split("/").length - b.split("/").length;
      })
      .slice(0, 8);

    const [rawReadme, rawPackageJson, ...rawSources] = await Promise.all([
      readmePath ? ((githubRequests += 1), fetchRawFile(params.repository, readmePath, commitSha)) : Promise.resolve(null),
      pkgPath ? ((githubRequests += 1), fetchRawFile(params.repository, pkgPath, commitSha)) : Promise.resolve(null),
      ...candidateSourceFiles.map((f) => {
        githubRequests += 1;
        return fetchRawFile(params.repository, f, commitSha);
      }),
    ]);

    const technologies = detectRepositoryTechnologies(blobPaths, rawPackageJson);
    const parsedManifest = rawPackageJson ? parsePackageManifest(rawPackageJson) : null;
    let mainField: string | null = null;
    if (rawPackageJson) {
      try {
        const parsed = JSON.parse(rawPackageJson) as { main?: unknown };
        if (typeof parsed.main === "string") mainField = parsed.main.replace(/^\.\//, "");
      } catch {
        // ignore
      }
    }

    const entryPoints = detectEntryPoints(blobPaths, mainField);
    const verifiedImports: { from: string; to: string }[] = [];
    const sourceExcerpts: { path: string; excerpt: string }[] = [];

    candidateSourceFiles.forEach((file, idx) => {
      const content = rawSources[idx];
      if (!content) return;
      for (const target of extractMultiLangImports(file, content, knownPaths)) {
        verifiedImports.push({ from: file, to: target });
      }
      if (sourceExcerpts.length < 5) {
        sourceExcerpts.push({
          path: file,
          excerpt: content.split("\n").slice(0, 45).join("\n").slice(0, 1400),
        });
      }
    });

    const readmeSummary = rawReadme
      ? rawReadme.replace(/```[\s\S]*?```/g, "").replace(/\s+/g, " ").trim().slice(0, 1400)
      : "";

    const deterministicSystem = buildDeterministicSystemArchitecture({
      repository: params.repository,
      description: repoMetadata.description ?? "",
      branch,
      commitSha,
      blobPaths,
      truncatedTree,
      technologies,
      entryPoints,
      verifiedImports,
      inspectedFiles: sourceExcerpts.length + (rawReadme ? 1 : 0),
      readmeSummary: readmeSummary.slice(0, 320),
    });

    let system: SystemDiagramData = deterministicSystem;

    if (!params.skipAi && blobPaths.length > 0 && process.env.GEMINI_API_KEY?.trim()) {
      const dirGroups = new Map<string, string[]>();
      for (const p of blobPaths) {
        const d = p.includes("/") ? p.split("/").slice(0, 2).join("/") : "(root)";
        const list = dirGroups.get(d) ?? [];
        list.push(p);
        dirGroups.set(d, list);
      }
      const promptCtx: ArchitecturePromptContext = {
        repository: params.repository,
        description: repoMetadata.description ?? "",
        branch,
        commitSha,
        technologies,
        manifestSummary: parsedManifest
          ? `name=${parsedManifest.name}, deps=${parsedManifest.topDependencies.map((d) => d.name).join(", ")}`
          : blobPaths.filter((p) => MANIFEST_RE.test(p)).join(", "),
        readmeExcerpt: readmeSummary,
        topDirectories: [...dirGroups.entries()]
          .sort((a, b) => b[1].length - a[1].length)
          .slice(0, 16)
          .map(([name, files]) => ({ name, count: files.length, sampleFiles: files.slice(0, 5) })),
        entryPoints,
        verifiedImports,
        sourceExcerpts,
        totalFiles: blobPaths.length,
        truncatedTree,
      };
      const geminiResult = await generateGeminiSystemArchitecture(promptCtx, knownPaths, params.signal);
      if (geminiResult) {
        system = geminiResult;
      }
    }

    const legacy = buildArchitectureGraph(params.repository, branch, blobPaths, truncatedTree);
    legacy.imports = verifiedImports.slice(0, 18);
    legacy.manifest = parsedManifest;

    return {
      architecture: legacy,
      system,
      treePaths: blobPaths.slice(0, 2500),
      githubRequests,
      durationMs: Date.now() - startedAt,
    };
  }
}
