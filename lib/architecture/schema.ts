import { z } from "zod";
import type {
  ArchitectureComponentEdge,
  ArchitectureComponentNode,
  ArchitectureEvidenceLevel,
  ArchitectureGroup,
  SystemDiagramData,
} from "@/types/architecture";

export const ARCHITECTURE_SCHEMA_VERSION = 1;
export const MAX_GROUPS = 16;
export const MAX_NODES = 48;
export const MAX_EDGES = 96;

const CREDENTIAL_PATH_RE =
  /(^|\/)(\.env($|\..*)|.*secret.*|.*credential.*|id_rsa|id_ed25519|.*\.pem|.*\.key|.*\.p12)$/i;

const EXCLUDED_DIR_RE =
  /(^|\/)(node_modules|\.git|\.next|\.nuxt|dist|build|out|coverage|__pycache__|\.pytest_cache|target\/debug|target\/release|vendor\/bundle|\.venv|venv)(\/|$)/i;

const BINARY_EXT_RE =
  /\.(png|jpe?g|gif|webp|ico|svg|woff2?|ttf|eot|otf|pdf|zip|tar|gz|bz2|7z|jar|war|exe|dll|so|dylib|bin|wasm|mp4|mp3|mov|avi|lock)$/i;

const MINIFIED_RE = /\.(min\.js|min\.css|bundle\.js|chunk\.js)$/i;

export function isExcludedArchitecturePath(path: string): boolean {
  const clean = path.trim().replace(/^\/+/, "");
  if (!clean || clean.includes("..") || clean.includes("\0")) return true;
  if (CREDENTIAL_PATH_RE.test(clean)) return true;
  if (EXCLUDED_DIR_RE.test(clean)) return true;
  if (BINARY_EXT_RE.test(clean)) return true;
  if (MINIFIED_RE.test(clean)) return true;
  if (/^(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|Gemfile\.lock)$/i.test(clean.split("/").pop() ?? "")) {
    return true;
  }
  return false;
}

export function isSafeRepositoryPath(path: string): boolean {
  const clean = path.trim().replace(/^\/+/, "");
  if (!clean || clean.length > 320 || clean.includes("..") || clean.includes("\0") || /[\r\n]/.test(clean)) {
    return false;
  }
  return !CREDENTIAL_PATH_RE.test(clean);
}

const EvidenceSchema = z.enum(["verified", "documented", "inferred", "external"]).catch("inferred");
const CategorySchema = z.enum(["primary", "api", "data", "infra", "ui", "external"]).catch("primary");
const EdgeTypeSchema = z.enum(["request", "data", "import", "control", "event", "build", "external"]).catch("import");
const NodeTypeSchema = z.enum(["component", "entrypoint", "external", "storage"]).catch("component");

const FileRefSchema = z.object({
  path: z.string().min(1).max(320),
  startLine: z.number().int().min(1).max(50_000).optional(),
  endLine: z.number().int().min(1).max(50_000).optional(),
  symbol: z.string().max(120).optional(),
});

export const RawGeminiArchitectureSchema = z.object({
  overview: z.string().min(12).max(1200),
  detailedOverview: z.string().max(2400).optional(),
  pattern: z.string().min(2).max(120).optional(),
  entryPoints: z
    .array(
      z.object({
        label: z.string().min(1).max(80),
        path: z.string().min(1).max(320),
        description: z.string().max(240).optional(),
      }),
    )
    .max(10)
    .optional(),
  groups: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        label: z.string().min(1).max(80),
        description: z.string().max(240).optional(),
        category: CategorySchema.optional(),
      }),
    )
    .min(1)
    .max(MAX_GROUPS),
  nodes: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        groupId: z.string().min(1).max(64),
        label: z.string().min(1).max(80),
        description: z.string().max(300).optional(),
        responsibilities: z.array(z.string().max(180)).max(6).optional(),
        category: CategorySchema.optional(),
        type: NodeTypeSchema.optional(),
        files: z.array(FileRefSchema).max(12).optional(),
        directories: z.array(z.string().max(200)).max(8).optional(),
        keyFunctions: z.array(z.string().max(100)).max(8).optional(),
        technologies: z.array(z.string().max(60)).max(8).optional(),
        evidence: EvidenceSchema.optional(),
      }),
    )
    .min(1)
    .max(MAX_NODES),
  edges: z
    .array(
      z.object({
        id: z.string().max(80).optional(),
        source: z.string().min(1).max(64),
        target: z.string().min(1).max(64),
        label: z.string().max(80).optional(),
        type: EdgeTypeSchema.optional(),
        evidence: EvidenceSchema.optional(),
      }),
    )
    .max(MAX_EDGES),
});

export type RawGeminiArchitecture = z.infer<typeof RawGeminiArchitectureSchema>;

function sanitizeId(raw: string, fallbackPrefix: string, index: number): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 56);
  return cleaned || `${fallbackPrefix}_${index}`;
}

export function sanitizeMermaidText(raw: string): string {
  return raw
    .replace(/%%\{[\s\S]*?\}%%/g, "")
    .replace(/["`<>[\]{}|\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 84);
}

export function buildSystemMermaid(
  groups: ArchitectureGroup[],
  nodes: ArchitectureComponentNode[],
  edges: ArchitectureComponentEdge[],
): string {
  const lines: string[] = ["flowchart TD"];
  const nodesByGroup = new Map<string, ArchitectureComponentNode[]>();

  for (const node of nodes) {
    const list = nodesByGroup.get(node.groupId) ?? [];
    list.push(node);
    nodesByGroup.set(node.groupId, list);
  }

  for (const group of groups) {
    const groupNodes = nodesByGroup.get(group.id) ?? [];
    if (groupNodes.length === 0) continue;
    const gId = `group_${sanitizeId(group.id, "grp", 0)}`;
    const gLabel = sanitizeMermaidText(group.label);
    lines.push(`  subgraph ${gId}["${gLabel}"]`);
    for (const node of groupNodes) {
      const nId = `node_${sanitizeId(node.id, "node", 0)}`;
      const fileHint = node.files[0]?.path ? ` (${node.files[0].path.split("/").pop()})` : "";
      const nLabel = sanitizeMermaidText(`${node.label}${fileHint}`);
      if (node.type === "storage") {
        lines.push(`    ${nId}[("${nLabel}")]`);
      } else if (node.type === "external") {
        lines.push(`    ${nId}(("${nLabel}"))`);
      } else {
        lines.push(`    ${nId}["${nLabel}"]`);
      }
    }
    lines.push("  end");
  }

  for (const edge of edges) {
    const src = `node_${sanitizeId(edge.source, "node", 0)}`;
    const tgt = `node_${sanitizeId(edge.target, "node", 0)}`;
    const arrow = edge.evidence === "verified" || edge.evidence === "documented" ? "-->" : "-.->";
    const label = sanitizeMermaidText(edge.label || "uses");
    lines.push(`  ${src} ${arrow}|"${label}"| ${tgt}`);
  }

  return lines.join("\n");
}

function clampText(text: string | undefined, max: number, fallback = ""): string {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return fallback;
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

export function validateAndRepairSystemArchitecture(
  raw: unknown,
  context: {
    repository: string;
    branch: string;
    commitSha: string;
    technologies: string[];
    knownPaths: Set<string>;
    inspectedFiles: number;
    totalFiles: number;
    truncatedTree: boolean;
    sourceMode: "gemini" | "deterministic";
    coverageNote: string;
  },
): SystemDiagramData | null {
  const parsed = RawGeminiArchitectureSchema.safeParse(raw);
  if (!parsed.success) return null;

  const data = parsed.data;
  const groups: ArchitectureGroup[] = [];
  const groupIds = new Set<string>();

  data.groups.slice(0, MAX_GROUPS).forEach((g, idx) => {
    let id = sanitizeId(g.id, "group", idx);
    while (groupIds.has(id)) id = `${id}_${idx}`;
    groupIds.add(id);
    groups.push({
      id,
      label: clampText(g.label, 64, `Subsystem ${idx + 1}`),
      description: clampText(g.description, 220, ""),
      category: g.category ?? "primary",
      order: idx,
    });
  });

  if (groups.length === 0) return null;
  const fallbackGroupId = groups[0].id;

  const nodes: ArchitectureComponentNode[] = [];
  const nodeIds = new Set<string>();
  const rawIdToCleanId = new Map<string, string>();

  data.nodes.slice(0, MAX_NODES).forEach((n, idx) => {
    let id = sanitizeId(n.id, "comp", idx);
    if (nodeIds.has(id)) {
      // Deduplicate duplicate node IDs cleanly
      let suffix = 2;
      while (nodeIds.has(`${id}_${suffix}`)) suffix += 1;
      id = `${id}_${suffix}`;
    }
    nodeIds.add(id);
    rawIdToCleanId.set(n.id, id);

    const cleanGroupId = sanitizeId(n.groupId, "group", 0);
    const groupId = groupIds.has(n.groupId)
      ? n.groupId
      : groupIds.has(cleanGroupId)
        ? cleanGroupId
        : fallbackGroupId;

    const validFiles = (n.files ?? [])
      .filter((f) => {
        if (!isSafeRepositoryPath(f.path)) return false;
        if (context.knownPaths.size > 0) {
          return context.knownPaths.has(f.path);
        }
        return true;
      })
      .slice(0, 8)
      .map((f) => {
        const startLine = f.startLine;
        const endLine = f.endLine && startLine && f.endLine >= startLine ? f.endLine : startLine;
        return {
          path: f.path,
          ...(startLine ? { startLine } : {}),
          ...(endLine ? { endLine } : {}),
          ...(f.symbol ? { symbol: clampText(f.symbol, 80) } : {}),
        };
      });

    const validDirs = (n.directories ?? [])
      .map((d) => d.trim().replace(/^\/+|\/+$/g, ""))
      .filter((d) => isSafeRepositoryPath(d))
      .slice(0, 6);

    // Downgrade evidence if component claims verified files but none matched knownPaths
    let evidence: ArchitectureEvidenceLevel = n.evidence ?? "inferred";
    if (evidence === "verified" && validFiles.length === 0 && validDirs.length === 0 && n.type !== "external") {
      evidence = "inferred";
    }

    nodes.push({
      id,
      groupId,
      label: clampText(n.label, 64, `Component ${idx + 1}`),
      description: clampText(n.description, 260, "Repository component."),
      responsibilities: (n.responsibilities ?? []).map((r) => clampText(r, 160)).filter(Boolean).slice(0, 5),
      category: n.category ?? "primary",
      type: n.type ?? "component",
      files: validFiles,
      directories: validDirs,
      keyFunctions: (n.keyFunctions ?? []).map((fn) => clampText(fn, 80)).filter(Boolean).slice(0, 6),
      technologies: (n.technologies ?? []).map((t) => clampText(t, 40)).filter(Boolean).slice(0, 6),
      evidence,
    });
  });

  if (nodes.length === 0) return null;

  const edges: ArchitectureComponentEdge[] = [];
  const edgeKeys = new Set<string>();

  data.edges.slice(0, MAX_EDGES).forEach((e, idx) => {
    const src = rawIdToCleanId.get(e.source) ?? sanitizeId(e.source, "comp", 0);
    const tgt = rawIdToCleanId.get(e.target) ?? sanitizeId(e.target, "comp", 0);
    if (!nodeIds.has(src) || !nodeIds.has(tgt) || src === tgt) return;
    const dedupeKey = `${src}->${tgt}:${clampText(e.label, 40)}`;
    if (edgeKeys.has(dedupeKey)) return;
    edgeKeys.add(dedupeKey);

    edges.push({
      id: sanitizeId(e.id || `edge_${idx}_${src}_${tgt}`, "edge", idx),
      source: src,
      target: tgt,
      label: clampText(e.label, 52, "interacts with"),
      type: e.type ?? "import",
      evidence: e.evidence ?? "inferred",
    });
  });

  const entryPoints = (data.entryPoints ?? [])
    .filter((ep) => isSafeRepositoryPath(ep.path) && (context.knownPaths.size === 0 || context.knownPaths.has(ep.path)))
    .slice(0, 8)
    .map((ep) => ({
      label: clampText(ep.label, 64),
      path: ep.path,
      description: clampText(ep.description, 180, ""),
    }));

  return {
    repository: context.repository,
    branch: context.branch,
    commitSha: context.commitSha,
    overview: clampText(data.overview, 850),
    detailedOverview: clampText(data.detailedOverview, 2000, clampText(data.overview, 850)),
    pattern: clampText(data.pattern, 96, "Modular repository architecture"),
    technologies: context.technologies.slice(0, 10),
    entryPoints,
    groups,
    nodes,
    edges,
    coverage: {
      inspectedFiles: context.inspectedFiles,
      totalFiles: context.totalFiles,
      truncatedTree: context.truncatedTree,
      sourceMode: context.sourceMode,
      note: context.coverageNote,
    },
    mermaid: buildSystemMermaid(groups, nodes, edges),
    generatedAt: new Date().toISOString(),
    schemaVersion: ARCHITECTURE_SCHEMA_VERSION,
  };
}
