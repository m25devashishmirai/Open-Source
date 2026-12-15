"use client";

import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  Download,
  ExternalLink,
  FolderGit2,
  GitBranch,
  GitCommit,
  Layers,
  Package,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ArchitectureImportEdge,
  ArchitectureLayerId,
  ArchitectureNode,
  RepositoryArchitecture,
} from "@/types";
import type {
  ArchitectureComponentNode,
  ArchitectureIssueHighlight,
  SystemArchitectureApiResponse,
  SystemDiagramData,
} from "@/types/architecture";
import { usePulse } from "@/components/shared/pulse-provider";
import { NoData } from "./activity-panel";
import { getSessionGitHubToken } from "./formatters";
import { SpatialArchitecture } from "./spatial-architecture";

const SystemDiagramCanvas = dynamic(
  () =>
    import("@/components/architecture/system-diagram-canvas").then((mod) => ({
      default: mod.SystemDiagramCanvas,
    })),
  {
    ssr: false,
    loading: () => <div className="pulse-skeleton-card" style={{ height: 520 }} />,
  },
);

const FileExplorer = dynamic(
  () =>
    import("@/components/architecture/file-explorer").then((mod) => ({
      default: mod.FileExplorer,
    })),
  {
    ssr: false,
    loading: () => <div className="pulse-skeleton-card" style={{ height: 420 }} />,
  },
);

type ArchView = "system" | "dependencies" | "spatial" | "files";

const nodeCoords: Record<ArchitectureLayerId, { x: number; y: number }> = {
  ui: { x: 24, y: 30 },
  api: { x: 244, y: 30 },
  core: { x: 464, y: 30 },
  data: { x: 684, y: 30 },
  tests: { x: 244, y: 206 },
  infra: { x: 464, y: 206 },
};

const NODE_W = 172;
const NODE_H = 88;

const layerAccent: Record<ArchitectureLayerId, string> = {
  ui: "#8978ff",
  api: "#58d4a0",
  core: "#79aaff",
  data: "#f3b869",
  tests: "#b19eff",
  infra: "#858896",
};

function shortText(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function shortFileName(path: string): string {
  const parts = path.split("/");
  return parts.length <= 2 ? path : `…/${parts.slice(-2).join("/")}`;
}

function edgePath(from: ArchitectureLayerId, to: ArchitectureLayerId): {
  d: string;
  lx: number;
  ly: number;
} {
  const a = nodeCoords[from];
  const b = nodeCoords[to];
  const ax = a.x + NODE_W / 2;
  const ay = a.y + NODE_H / 2;
  const bx = b.x + NODE_W / 2;
  const by = b.y + NODE_H / 2;

  if (Math.abs(a.y - b.y) < 10) {
    const x1 = a.x + NODE_W;
    const x2 = b.x;
    const y1 = ay;
    const y2 = by;
    const dx = Math.abs(x2 - x1);
    const arc = dx > 200 ? -42 : 0;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2 + arc;
    return {
      d: `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`,
      lx: mx,
      ly: my - (arc < 0 ? 6 : 8),
    };
  }

  const y1 = a.y > b.y ? a.y : a.y + NODE_H;
  const y2 = a.y > b.y ? b.y + NODE_H : b.y;
  const cy = (y1 + y2) / 2;
  return {
    d: `M ${ax} ${y1} C ${ax} ${cy}, ${bx} ${cy}, ${bx} ${y2}`,
    lx: (ax + bx) / 2,
    ly: cy - 6,
  };
}

function adaptLegacyArchitectureToSystem(arch: RepositoryArchitecture): SystemDiagramData {
  return {
    repository: arch.repository,
    branch: arch.defaultBranch,
    commitSha: arch.defaultBranch,
    overview: `${arch.repository} spans ${arch.totalFiles} files organized across ${arch.nodes.length} structural layers (${arch.stack.join(", ") || "source modules"}).`,
    detailedOverview: `${arch.repository} structural overview derived from repository layers and sample files.`,
    pattern: "Layered Repository Structure",
    technologies: arch.stack ?? [],
    entryPoints: [],
    groups: arch.nodes.map((n, idx) => ({
      id: `grp_${n.id}`,
      label: n.label,
      description: n.subtitle,
      category: n.id === "ui" ? "ui" : n.id === "api" ? "api" : n.id === "data" ? "data" : n.id === "infra" || n.id === "tests" ? "infra" : "primary",
      order: idx,
    })),
    nodes: arch.nodes.map((n) => ({
      id: n.id,
      groupId: `grp_${n.id}`,
      label: n.label,
      description: n.subtitle || `${n.fileCount} file(s)`,
      responsibilities: n.directories.map((d) => `${d.name} (${d.count} files)`),
      category: n.id === "ui" ? "ui" : n.id === "api" ? "api" : n.id === "data" ? "data" : n.id === "infra" || n.id === "tests" ? "infra" : "primary",
      type: "component",
      files: n.sampleFiles.map((path) => ({ path })),
      directories: n.directories.map((d) => d.name),
      childCount: n.fileCount,
      evidence: "verified",
    })),
    edges: arch.edges.map((e, i) => ({
      id: `leg_${i}`,
      source: e.from,
      target: e.to,
      label: e.label,
      type: "import",
      evidence: "inferred",
    })),
    coverage: {
      inspectedFiles: arch.totalFiles,
      totalFiles: arch.totalFiles,
      truncatedTree: arch.truncated,
      sourceMode: "deterministic",
      note: "Adapted from structural layer analysis.",
    },
    mermaid: arch.mermaid,
    generatedAt: new Date().toISOString(),
    schemaVersion: 1,
  };
}

function ImportGraphSvg({
  imports,
  repository,
  defaultBranch,
  svgRef,
}: {
  imports: ArchitectureImportEdge[];
  repository: string;
  defaultBranch: string;
  svgRef: React.RefObject<SVGSVGElement | null>;
}) {
  const sources = useMemo(() => [...new Set(imports.map((e) => e.from))].slice(0, 6), [imports]);
  const targets = useMemo(() => [...new Set(imports.map((e) => e.to))].slice(0, 7), [imports]);
  const rowCount = Math.max(sources.length, targets.length, 1);
  const height = Math.max(220, rowCount * 48 + 36);

  const posFor = (col: "left" | "right", index: number, total: number) => {
    const x = col === "left" ? 36 : 584;
    const spacing = (height - 40) / Math.max(total, 1);
    const y = 20 + index * spacing + Math.max(0, (spacing - 34) / 2);
    return { x, y };
  };

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 880 ${height}`}
      className="arch-svg"
      role="img"
      aria-label={`File import graph for ${repository}`}
    >
      <defs>
        <marker id="imp-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="rgba(137, 120, 255, 0.72)" />
        </marker>
      </defs>

      {imports.map((edge, idx) => {
        const sIdx = sources.indexOf(edge.from);
        const tIdx = targets.indexOf(edge.to);
        if (sIdx === -1 || tIdx === -1) return null;
        const p1 = posFor("left", sIdx, sources.length);
        const p2 = posFor("right", tIdx, targets.length);
        const x1 = p1.x + 258;
        const y1 = p1.y + 17;
        const x2 = p2.x;
        const y2 = p2.y + 17;
        const cx = (x1 + x2) / 2;
        return (
          <path
            key={`${edge.from}-${edge.to}-${idx}`}
            d={`M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`}
            className="arch-edge-path"
            markerEnd="url(#imp-arrow)"
          />
        );
      })}

      {sources.map((file, idx) => {
        const p = posFor("left", idx, sources.length);
        return (
          <a key={`src-${file}`} href={`https://github.com/${repository}/blob/${defaultBranch}/${file}`} target="_blank" rel="noreferrer">
            <g className="arch-node-group" transform={`translate(${p.x}, ${p.y})`}>
              <rect width="258" height="34" rx="10" className="arch-node-box" />
              <rect width="4" height="34" rx="2" fill="#8978ff" />
              <text x="14" y="21" className="arch-node-sub">{shortFileName(file)}</text>
            </g>
          </a>
        );
      })}

      {targets.map((file, idx) => {
        const p = posFor("right", idx, targets.length);
        return (
          <a key={`tgt-${file}`} href={`https://github.com/${repository}/blob/${defaultBranch}/${file}`} target="_blank" rel="noreferrer">
            <g className="arch-node-group" transform={`translate(${p.x}, ${p.y})`}>
              <rect width="258" height="34" rx="10" className="arch-node-box" />
              <rect width="4" height="34" rx="2" fill="#58d4a0" />
              <text x="14" y="21" className="arch-node-sub">{shortFileName(file)}</text>
            </g>
          </a>
        );
      })}
    </svg>
  );
}

export function ArchitecturePanel({
  repository,
  defaultBranch,
}: {
  repository: string;
  defaultBranch: string;
}) {
  const searchParams = useSearchParams();
  const { openAssistantWithArchitecture } = usePulse();

  const initialViewParam = searchParams.get("view");
  const initialComponentParam = searchParams.get("component");
  const issueParam = searchParams.get("issue");
  const issueTitleParam = searchParams.get("title") ?? "";
  const issueFilesParam = searchParams.get("files") ?? "";

  const [data, setData] = useState<RepositoryArchitecture | null>(null);
  const [system, setSystem] = useState<SystemDiagramData | null>(null);
  const [treePaths, setTreePaths] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [stageText, setStageText] = useState("Reading repository structure...");
  const [error, setError] = useState<string | null>(null);
  const [selectedLayer, setSelectedLayer] = useState<ArchitectureLayerId | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(initialComponentParam);
  const [view, setView] = useState<ArchView>(() =>
    initialViewParam === "dependencies" || initialViewParam === "spatial" || initialViewParam === "files"
      ? initialViewParam
      : "system",
  );
  const [overviewExpanded, setOverviewExpanded] = useState(false);
  const [fileToPreview, setFileToPreview] = useState<string | null>(null);
  const [copiedMermaid, setCopiedMermaid] = useState(false);
  const [issueDismissed, setIssueDismissed] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const loadArchitecture = useCallback(
    async (forceRefresh = false, skipAi = false) => {
      const ctrl = new AbortController();
      setLoading(true);
      setError(null);
      setStageText("Reading repository structure & mapping subsystems...");
      const token = getSessionGitHubToken();
      const headers: Record<string, string> = {};
      if (token) headers["x-github-token"] = token;

      try {
        const res = await fetch(
          `/api/architecture/system?repo=${encodeURIComponent(repository)}&branch=${encodeURIComponent(defaultBranch)}${forceRefresh ? "&refresh=1" : ""}${skipAi ? "&skipAi=1" : ""}`,
          { headers, signal: ctrl.signal },
        );
        const body = await res.json();
        if (!res.ok) {
          throw new Error(body.error || "Could not analyze repository architecture.");
        }

        if (body && typeof body === "object" && "system" in body && "architecture" in body) {
          const full = body as SystemArchitectureApiResponse;
          setData(full.architecture);
          setSystem(full.system);
          setTreePaths(full.treePaths ?? []);
          const firstLayer = full.architecture.nodes[0]?.id ?? null;
          setSelectedLayer((prev) =>
            prev && full.architecture.nodes.some((n) => n.id === prev) ? prev : firstLayer,
          );
        } else {
          const legacy = body as RepositoryArchitecture;
          setData(legacy);
          setSystem(adaptLegacyArchitectureToSystem(legacy));
          const allSamplePaths = legacy.nodes.flatMap((n) => n.sampleFiles);
          setTreePaths(allSamplePaths);
          setSelectedLayer(legacy.nodes[0]?.id ?? null);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not load repository architecture.");
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }

      return () => ctrl.abort();
    },
    [repository, defaultBranch],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadArchitecture(false, false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadArchitecture]);

  const issueHighlight = useMemo<ArchitectureIssueHighlight | null>(() => {
    if (!issueParam || issueDismissed || !system) return null;
    const issueNum = Number(issueParam);
    if (!Number.isFinite(issueNum) || issueNum <= 0) return null;

    const hintFiles = issueFilesParam
      .split(",")
      .map((f) => f.trim())
      .filter(Boolean);
    const titleWords = issueTitleParam
      .toLowerCase()
      .split(/[^a-z0-9_]+/)
      .filter((w) => w.length >= 4);

    const exactNodeIds: string[] = [];
    const inferredNodeIds: string[] = [];
    const matchedFiles: string[] = [];

    for (const node of system.nodes) {
      const nodeFiles = node.files.map((f) => f.path);
      const exactHit = hintFiles.some((hf) =>
        nodeFiles.some((nf) => nf === hf || nf.endsWith(`/${hf}`) || hf.startsWith(`${node.directories[0] ?? "__none__"}/`)),
      );
      if (exactHit) {
        exactNodeIds.push(node.id);
        for (const hf of hintFiles) {
          if (!matchedFiles.includes(hf)) matchedFiles.push(hf);
        }
        continue;
      }

      const text = `${node.label} ${node.description} ${node.directories.join(" ")}`.toLowerCase();
      if (titleWords.some((w) => text.includes(w))) {
        inferredNodeIds.push(node.id);
      }
    }

    const relatedTestFiles = treePaths
      .filter((p) => /\.(test|spec)\./i.test(p) && hintFiles.some((hf) => p.includes(hf.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "__none__")))
      .slice(0, 4);

    return {
      issueNumber: issueNum,
      issueTitle: issueTitleParam || `Issue #${issueNum}`,
      exactNodeIds,
      inferredNodeIds,
      matchedFiles,
      relatedTestFiles,
    };
  }, [issueParam, issueTitleParam, issueFilesParam, issueDismissed, system, treePaths]);

  const activeNode: ArchitectureNode | null =
    data?.nodes.find((n) => n.id === selectedLayer) ?? data?.nodes[0] ?? null;

  const handleCopyMermaid = async () => {
    const mermaidText = system?.mermaid ?? data?.mermaid;
    if (!mermaidText) return;
    try {
      await navigator.clipboard.writeText(mermaidText);
      setCopiedMermaid(true);
      setTimeout(() => setCopiedMermaid(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleDownloadSvg = () => {
    if (!svgRef.current || !data) return;
    const xml = new XMLSerializer().serializeToString(svgRef.current);
    const blob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${data.repository.replace("/", "-")}-dependencies.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleAskAiAboutComponent = (comp: ArchitectureComponentNode) => {
    openAssistantWithArchitecture(
      {
        label: comp.label,
        summary: comp.description,
        files: comp.files.map((f) => f.path),
      },
      `Explain the "${comp.label}" component in ${repository} and how it interacts with connected modules.`,
    );
  };

  const handleLocateFileInArchitecture = (path: string) => {
    if (!system) return;
    const hit =
      system.nodes.find((n) => n.files.some((f) => f.path === path)) ??
      system.nodes.find((n) => n.directories.some((d) => path.startsWith(`${d}/`)));
    if (hit) {
      setSelectedNodeId(hit.id);
    }
    setView("system");
  };

  if (loading && !system) {
    return (
      <section className="panel" aria-label="Architecture explorer">
        <div className="arch-loading-banner">
          <RefreshCw size={15} className="spin" />
          <span>{stageText}</span>
        </div>
        <div className="pulse-skeleton-card" style={{ height: 480 }} />
      </section>
    );
  }

  if (error && !system) {
    return (
      <section className="panel" aria-label="Architecture explorer">
        <div className="arch-error-box">
          <AlertTriangle size={16} />
          <span>{error}</span>
          <button type="button" onClick={() => void loadArchitecture(true, false)}>
            Retry
          </button>
        </div>
      </section>
    );
  }

  if (!data || !system) {
    return (
      <section className="panel" aria-label="Architecture explorer">
        <NoData text="Repository architecture could not be inspected." />
      </section>
    );
  }

  return (
    <section className="panel arch-explorer-panel" aria-label="Architecture explorer">
      <div className="arch-top-bar">
        <div className="arch-identity-strip">
          <span className="arch-id-badge mono">
            <FolderGit2 size={13} />
            {system.repository}
          </span>
          <span className="arch-id-badge mono">
            <GitBranch size={13} />
            {system.branch}
          </span>
          <span className="arch-id-badge mono" title={`Commit ${system.commitSha}`}>
            <GitCommit size={13} />
            {system.commitSha.slice(0, 7)}
          </span>
          <span className={`arch-mode-badge ${system.coverage.sourceMode}`}>
            <Sparkles size={12} />
            {system.coverage.sourceMode === "gemini" ? "Gemini AI + Source" : "Deterministic Source"}
          </span>
          {system.coverage.sourceMode === "deterministic" && (
            <button
              type="button"
              className="arch-retry-ai-btn"
              onClick={() => void loadArchitecture(true, false)}
              disabled={loading}
              title="Retry AI-enhanced architectural grouping"
            >
              <RefreshCw size={12} className={loading ? "spin" : ""} />
              Retry AI enhancement
            </button>
          )}
        </div>

        <div className="arch-controls">
          <div className="arch-tabs" role="tablist" aria-label="Architecture views">
            <button
              type="button"
              role="tab"
              aria-selected={view === "system"}
              className={view === "system" ? "active" : ""}
              onClick={() => setView("system")}
            >
              System Diagram
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "dependencies"}
              className={view === "dependencies" ? "active" : ""}
              onClick={() => setView("dependencies")}
            >
              Dependencies
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "spatial"}
              className={view === "spatial" ? "active" : ""}
              onClick={() => setView("spatial")}
            >
              3D Explorer
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "files"}
              className={view === "files" ? "active" : ""}
              onClick={() => setView("files")}
            >
              File Explorer
            </button>
          </div>
        </div>
      </div>

      <div className="arch-overview-card">
        <div className="arch-overview-main">
          <div className="arch-overview-meta">
            <span className="arch-pattern-pill">{system.pattern}</span>
            {system.technologies.slice(0, 5).map((tech) => (
              <span key={tech} className="arch-tech-pill">{tech}</span>
            ))}
          </div>
          <p className="arch-overview-text">{system.overview}</p>
          {overviewExpanded && (
            <div className="arch-overview-expanded">
              <p>{system.detailedOverview}</p>
              {system.entryPoints.length > 0 && (
                <div className="arch-entrypoints-row">
                  <span className="arch-ep-label">Entry points:</span>
                  {system.entryPoints.map((ep) => (
                    <button
                      key={ep.path}
                      type="button"
                      className="arch-ep-chip mono"
                      onClick={() => {
                        setFileToPreview(ep.path);
                        setView("files");
                      }}
                      title={ep.description}
                    >
                      {ep.path}
                    </button>
                  ))}
                </div>
              )}
              <p className="arch-coverage-note">{system.coverage.note}</p>
            </div>
          )}
        </div>
        <button
          type="button"
          className="arch-overview-toggle"
          onClick={() => setOverviewExpanded((v) => !v)}
          aria-expanded={overviewExpanded}
        >
          {overviewExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          {overviewExpanded ? "Less" : "Details"}
        </button>
      </div>

      {issueHighlight && (
        <div className="arch-issue-banner" role="status">
          <div className="arch-issue-banner-info">
            <Compass size={15} />
            <div>
              <strong>
                Issue #{issueHighlight.issueNumber}: {issueHighlight.issueTitle}
              </strong>
              <span>
                {issueHighlight.exactNodeIds.length > 0
                  ? ` ${issueHighlight.exactNodeIds.length} verified component match(es)`
                  : issueHighlight.inferredNodeIds.length > 0
                    ? ` ${issueHighlight.inferredNodeIds.length} potentially relevant component(s)`
                    : " No exact component file match found from issue text."}
              </span>
            </div>
          </div>
          <div className="arch-issue-banner-actions">
            <Link
              href={`/dashboard/issues?repo=${encodeURIComponent(repository)}&issue=${issueHighlight.issueNumber}`}
              className="arch-banner-btn"
            >
              Back to issue
            </Link>
            <button
              type="button"
              className="arch-banner-btn"
              onClick={() => setIssueDismissed(true)}
              aria-label="Dismiss issue highlight"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {view === "system" && (
        <SystemDiagramCanvas
          key={`${system.repository}:${system.commitSha}`}
          system={system}
          selectedNodeId={selectedNodeId}
          onSelectNodeId={setSelectedNodeId}
          issueHighlight={issueHighlight}
          onViewSource={(path) => {
            setFileToPreview(path);
            setView("files");
          }}
          onAskAi={handleAskAiAboutComponent}
        />
      )}

      {view === "dependencies" && (
        <div className="arch-deps-view">
          <div className="arch-deps-toolbar">
            <div className="arch-stack">
              <span className="arch-stack-label">
                <Layers size={12} /> Stack
              </span>
              {data.stack.map((tech) => (
                <span key={tech} className="arch-stack-pill">{tech}</span>
              ))}
            </div>
            <div className="arch-actions">
              <button type="button" className="arch-btn" onClick={handleCopyMermaid}>
                {copiedMermaid ? <Check size={14} /> : <Copy size={14} />}
                <span>{copiedMermaid ? "Copied" : "Copy Mermaid"}</span>
              </button>
              <button type="button" className="arch-btn" onClick={handleDownloadSvg}>
                <Download size={14} />
                <span>SVG</span>
              </button>
            </div>
          </div>

          <div className="arch-canvas-wrap">
            <svg
              ref={svgRef}
              viewBox="0 0 880 326"
              className="arch-svg"
              role="img"
              aria-label={`Layer dependency diagram for ${data.repository}`}
            >
              <defs>
                <marker id="arch-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="rgba(137, 120, 255, 0.72)" />
                </marker>
              </defs>
              {data.edges.map((edge) => {
                const { d, lx, ly } = edgePath(edge.from, edge.to);
                const highlighted = selectedLayer === edge.from || selectedLayer === edge.to;
                return (
                  <g key={`${edge.from}-${edge.to}`}>
                    <path d={d} className={`arch-edge-path ${highlighted ? "active" : ""}`} markerEnd="url(#arch-arrow)" />
                    <text x={lx} y={ly} textAnchor="middle" className="arch-edge-label">{edge.label}</text>
                  </g>
                );
              })}
              {data.nodes.map((node) => {
                const pos = nodeCoords[node.id];
                if (!pos) return null;
                const active = selectedLayer === node.id;
                const color = layerAccent[node.id];
                return (
                  <g
                    key={node.id}
                    className={`arch-node-group ${active ? "active" : ""}`}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    onClick={() => setSelectedLayer(node.id)}
                  >
                    <rect width={NODE_W} height={NODE_H} rx="14" className="arch-node-box" />
                    <rect width="5" height={NODE_H} rx="2.5" fill={color} />
                    <text x="16" y="27" className="arch-node-title">{node.label}</text>
                    <text x="16" y="47" className="arch-node-sub">{shortText(node.subtitle || `${node.fileCount} files`, 24)}</text>
                    <text x="16" y="69" className="arch-node-count">{node.fileCount} files</text>
                  </g>
                );
              })}
            </svg>
          </div>

          {data.imports && data.imports.length > 0 && (
            <div className="arch-canvas-wrap" style={{ marginTop: 12 }}>
              <ImportGraphSvg
                imports={data.imports}
                repository={data.repository}
                defaultBranch={data.defaultBranch}
                svgRef={svgRef}
              />
            </div>
          )}

          {data.manifest && (
            <div className="arch-manifest-card" style={{ marginTop: 12 }}>
              <div className="arch-detail-head">
                <div>
                  <span className="eyebrow">Package Manifest</span>
                  <h3>{data.manifest.name ?? data.repository}</h3>
                </div>
                <span className="arch-count-badge">
                  <Package size={12} /> {data.manifest.dependencyCount} deps · {data.manifest.devDependencyCount} dev
                </span>
              </div>
              <div className="arch-manifest-pills">
                {data.manifest.topDependencies.map((dep) => (
                  <span key={dep.name} className="arch-dir-pill">
                    <span>{dep.name}</span>
                    <strong>{dep.version}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}

          {activeNode && (
            <div className="arch-detail-card" style={{ marginTop: 12 }}>
              <div className="arch-detail-head">
                <div>
                  <span className="eyebrow">Selected Layer</span>
                  <h3>{activeNode.label}</h3>
                </div>
                <span className="arch-count-badge">{activeNode.fileCount} files</span>
              </div>
              <div className="arch-sample-files">
                {activeNode.sampleFiles.map((file) => (
                  <a
                    key={file}
                    href={`https://github.com/${data.repository}/blob/${data.defaultBranch}/${file}`}
                    target="_blank"
                    rel="noreferrer"
                    className="arch-file-link"
                  >
                    <FolderGit2 size={12} />
                    <span>{file}</span>
                    <ExternalLink size={11} />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {view === "spatial" && (
        <div className="arch-spatial-view">
          <div className="arch-canvas-wrap">
            <SpatialArchitecture architecture={data} onSelect={(id) => setSelectedLayer(id)} />
          </div>
          {activeNode && (
            <div className="arch-detail-card" style={{ marginTop: 12 }}>
              <div className="arch-detail-head">
                <div>
                  <span className="eyebrow">Selected Layer</span>
                  <h3>{activeNode.label}</h3>
                </div>
                <span className="arch-count-badge">{activeNode.fileCount} files</span>
              </div>
              <div className="arch-sample-files">
                {activeNode.sampleFiles.map((file) => (
                  <a
                    key={file}
                    href={`https://github.com/${data.repository}/blob/${data.defaultBranch}/${file}`}
                    target="_blank"
                    rel="noreferrer"
                    className="arch-file-link"
                  >
                    <FolderGit2 size={12} />
                    <span>{file}</span>
                    <ExternalLink size={11} />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {view === "files" && (
        <FileExplorer
          key={fileToPreview ?? "__default__"}
          repository={system.repository}
          commitSha={system.commitSha}
          treePaths={treePaths}
          initialFilePath={fileToPreview}
          onLocateInArchitecture={handleLocateFileInArchitecture}
          onAskAiAboutFile={(path, excerpt) => {
            openAssistantWithArchitecture(
              {
                label: path,
                summary: `Source file preview (${excerpt.split("\n").length} lines)`,
                files: [path],
              },
              `Explain what \`${path}\` does in ${repository} and how it fits into the repository architecture.`,
            );
          }}
        />
      )}
    </section>
  );
}
