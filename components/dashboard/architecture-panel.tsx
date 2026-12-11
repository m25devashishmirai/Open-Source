"use client";

import { Check, Copy, ExternalLink, FolderGit2, GitBranch, Layers, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { ArchitectureLayerId, ArchitectureNode, RepositoryArchitecture } from "@/types";
import { NoData } from "./activity-panel";
import { getSessionGitHubToken } from "./formatters";

type ArchView = "flow" | "tree";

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
    // Horizontal connection on the same row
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

  // Vertical / diagonal connection between rows
  const y1 = a.y > b.y ? a.y : a.y + NODE_H;
  const y2 = a.y > b.y ? b.y + NODE_H : b.y;
  const cy = (y1 + y2) / 2;
  return {
    d: `M ${ax} ${y1} C ${ax} ${cy}, ${bx} ${cy}, ${bx} ${y2}`,
    lx: (ax + bx) / 2,
    ly: cy - 6,
  };
}

export function ArchitecturePanel({
  repository,
  defaultBranch,
}: {
  repository: string;
  defaultBranch: string;
}) {
  const [arch, setArch] = useState<RepositoryArchitecture | null>(null);
  const [error, setError] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);
  const [view, setView] = useState<ArchView>("flow");
  const [selectedId, setSelectedId] = useState<ArchitectureLayerId | null>(null);
  const [mermaidCopied, setMermaidCopied] = useState(false);

  const loading =
    !error && (!arch || arch.repository.toLowerCase() !== repository.toLowerCase());

  useEffect(() => {
    let active = true;
    const token = getSessionGitHubToken();
    const path = repository.split("/").map(encodeURIComponent).join("/");
    void fetch(
      `/api/architecture/${path}?branch=${encodeURIComponent(defaultBranch)}`,
      token ? { headers: { "x-github-token": token } } : undefined,
    )
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Could not load architecture.");
        return data as RepositoryArchitecture;
      })
      .then((parsed) => {
        if (!active) return;
        setError("");
        setArch(parsed);
        setSelectedId(parsed.nodes[0]?.id ?? null);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setError(reason instanceof Error ? reason.message : "Architecture inspection failed.");
        setArch(null);
      });

    return () => {
      active = false;
    };
  }, [repository, defaultBranch, reloadNonce]);

  const reloadArchitecture = useCallback(() => {
    setError("");
    setArch(null);
    setReloadNonce((n) => n + 1);
  }, []);

  async function copyMermaid() {
    if (!arch) return;
    try {
      await navigator.clipboard.writeText(arch.mermaid);
      setMermaidCopied(true);
      window.setTimeout(() => setMermaidCopied(false), 2500);
    } catch {
      setMermaidCopied(false);
    }
  }

  const activeNode: ArchitectureNode | null =
    arch?.nodes.find((node) => node.id === selectedId) ?? arch?.nodes[0] ?? null;

  return (
    <section className="panel architecture-panel" id="architecture">
      <div className="panel-heading compact">
        <div>
          <div className="eyebrow">SYSTEM DESIGN &amp; MODULE FLOW</div>
          <h2>Repository architecture</h2>
          <p>
            Interactive layer flowchart and file connections derived from{" "}
            <code>{defaultBranch}</code>.
          </p>
        </div>
        <div className="chart-controls">
          <div className="chart-tabs" role="group" aria-label="Architecture view">
            <button
              type="button"
              className={view === "flow" ? "selected" : ""}
              onClick={() => setView("flow")}
            >
              System flow
            </button>
            <button
              type="button"
              className={view === "tree" ? "selected" : ""}
              onClick={() => setView("tree")}
            >
              Directory map
            </button>
          </div>
          {arch && (
            <button
              type="button"
              className="copy-report-button"
              onClick={() => void copyMermaid()}
              title="Copy Mermaid flowchart syntax"
            >
              {mermaidCopied ? <Check size={13} /> : <Copy size={13} />}
              {mermaidCopied ? "Mermaid copied" : "Copy Mermaid"}
            </button>
          )}
        </div>
      </div>

      {loading && (
        <div className="arch-loading">
          <div className="spinner" />
          <span>Mapping repository tree and module connections…</span>
        </div>
      )}

      {!loading && error && (
        <div className="arch-error">
          <span>{error}</span>
          <button type="button" className="copy-report-button" onClick={reloadArchitecture}>
            <RefreshCw size={12} />
            Retry
          </button>
        </div>
      )}

      {!loading && !error && arch && (
        <>
          {arch.stack.length > 0 && (
            <div className="arch-stack-row">
              <span className="arch-stack-label">
                <Layers size={12} /> STACK
              </span>
              {arch.stack.map((tech) => (
                <span key={tech} className="outline-tag">
                  {tech}
                </span>
              ))}
              <span className="arch-file-total">
                {arch.totalFiles.toLocaleString()} files{arch.truncated ? " (truncated)" : ""}
              </span>
            </div>
          )}

          {arch.nodes.length === 0 ? (
            <NoData text="No standard source layers detected in the root tree." />
          ) : view === "flow" ? (
            <div className="arch-diagram-wrap">
              <svg
                viewBox="0 0 880 320"
                className="arch-svg"
                role="img"
                aria-label={`System architecture flowchart for ${arch.repository}`}
              >
                <defs>
                  <marker
                    id="arch-arrow"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--muted)" />
                  </marker>
                  <marker
                    id="arch-arrow-active"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#8978ff" />
                  </marker>
                </defs>

                {arch.edges.map((edge) => {
                  const geom = edgePath(edge.from, edge.to);
                  const highlighted =
                    activeNode?.id === edge.from || activeNode?.id === edge.to;
                  return (
                    <g
                      key={`${edge.from}-${edge.to}`}
                      className={`arch-edge ${highlighted ? "active" : ""}`}
                    >
                      <path
                        d={geom.d}
                        fill="none"
                        stroke={highlighted ? "#8978ff" : "var(--border)"}
                        strokeWidth={highlighted ? 2 : 1.4}
                        strokeDasharray={edge.from === "tests" || edge.from === "infra" ? "4 3" : undefined}
                        markerEnd={
                          highlighted ? "url(#arch-arrow-active)" : "url(#arch-arrow)"
                        }
                      />
                      <text
                        x={geom.lx}
                        y={geom.ly}
                        textAnchor="middle"
                        className="arch-edge-label"
                      >
                        {edge.label}
                      </text>
                    </g>
                  );
                })}

                {arch.nodes.map((node) => {
                  const pos = nodeCoords[node.id];
                  const isActive = activeNode?.id === node.id;
                  const accent = layerAccent[node.id];
                  return (
                    <g
                      key={node.id}
                      transform={`translate(${pos.x}, ${pos.y})`}
                      className={`arch-node ${isActive ? "active" : ""}`}
                      onClick={() => setSelectedId(node.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelectedId(node.id);
                        }
                      }}
                    >
                      <rect
                        width={NODE_W}
                        height={NODE_H}
                        rx={10}
                        fill="var(--surface-raised)"
                        stroke={isActive ? accent : "var(--border)"}
                        strokeWidth={isActive ? 2 : 1}
                      />
                      <rect x={0} y={14} width={4} height={NODE_H - 28} rx={2} fill={accent} />
                      <text x={16} y={28} className="arch-node-title">
                        {node.label}
                      </text>
                      <text x={16} y={48} className="arch-node-sub">
                        {node.subtitle || node.id}
                      </text>
                      <text x={16} y={71} className="arch-node-count">
                        {node.fileCount} {node.fileCount === 1 ? "file" : "files"}
                      </text>
                    </g>
                  );
                })}
              </svg>

              {activeNode && (
                <div className="arch-inspector">
                  <div className="arch-inspector-head">
                    <div>
                      <span
                        className="arch-inspector-dot"
                        style={{ background: layerAccent[activeNode.id] }}
                      />
                      <strong>{activeNode.label}</strong>
                      <small>{activeNode.fileCount} files matched</small>
                    </div>
                    <span className="outline-tag">
                      <GitBranch size={11} /> {arch.defaultBranch}
                    </span>
                  </div>
                  <div className="arch-inspector-cols">
                    <div>
                      <div className="arch-subhead">TOP DIRECTORIES</div>
                      <div className="arch-dir-pills">
                        {activeNode.directories.map((dir) => (
                          <span key={dir.name} className="arch-dir-pill">
                            <FolderGit2 size={11} />
                            {dir.name}
                            <b>{dir.count}</b>
                          </span>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="arch-subhead">SAMPLE FILES</div>
                      <div className="arch-file-links">
                        {activeNode.sampleFiles.map((file) => (
                          <a
                            key={file}
                            href={`https://github.com/${arch.repository}/blob/${encodeURIComponent(arch.defaultBranch)}/${file}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <span>{file}</span>
                            <ExternalLink size={11} />
                          </a>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="arch-tree-list">
              {arch.topDirectories.map((dir) => {
                const max = Math.max(arch.topDirectories[0]?.count ?? 1, 1);
                return (
                  <div className="arch-tree-row" key={dir.name}>
                    <span className="arch-tree-name">
                      <FolderGit2 size={13} /> {dir.name}
                    </span>
                    <div className="contribution-track">
                      <i style={{ width: `${Math.max(4, (dir.count / max) * 100)}%` }} />
                    </div>
                    <strong>{dir.count} files</strong>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
