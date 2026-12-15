"use client";

import {
  ArrowDownLeft,
  ArrowUpRight,
  Code2,
  ExternalLink,
  FolderOpen,
  GitFork,
  Layers,
  Maximize2,
  MessageSquare,
  SearchCheck,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import type {
  ArchitectureComponentEdge,
  ArchitectureComponentNode,
  ArchitectureGroup,
} from "@/types/architecture";

interface ComponentInspectorProps {
  repository: string;
  commitSha: string;
  component: ArchitectureComponentNode | null;
  group?: ArchitectureGroup;
  groupComponents?: ArchitectureComponentNode[];
  isGroupCollapsed?: boolean;
  onExpandGroup?: (groupId: string) => void;
  allNodes: ArchitectureComponentNode[];
  edges: ArchitectureComponentEdge[];
  highlightMode: "none" | "neighbors" | "upstream" | "downstream" | "path";
  onSetHighlightMode: (mode: "none" | "neighbors" | "upstream" | "downstream" | "path") => void;
  onStartPathTrace: () => void;
  pathTracingActive: boolean;
  onSelectNode: (nodeId: string) => void;
  onViewSource: (path: string) => void;
  onAskAi: (component: ArchitectureComponentNode) => void;
  onClose: () => void;
}

const EVIDENCE_LABELS: Record<string, string> = {
  verified: "Verified source",
  documented: "Documented",
  inferred: "Inferred flow",
  external: "External actor",
};

export function ComponentInspector({
  repository,
  commitSha,
  component,
  group,
  groupComponents = [],
  isGroupCollapsed = false,
  onExpandGroup,
  allNodes,
  edges,
  highlightMode,
  onSetHighlightMode,
  onStartPathTrace,
  pathTracingActive,
  onSelectNode,
  onViewSource,
  onAskAi,
  onClose,
}: ComponentInspectorProps) {
  // Subsystem Group Inspector when a collapsed group card is selected
  if (!component && group) {
    return (
      <aside className="arch-inspector" aria-label={`Inspector for ${group.label}`}>
        <div className="arch-inspector-head">
          <div className="arch-inspector-title-wrap">
            <div className="arch-inspector-badges">
              <span className={`arch-cat-pill cat-${group.category}`}>Subsystem</span>
              <span className="arch-evidence-pill ev-verified">
                {groupComponents.length} component{groupComponents.length === 1 ? "" : "s"}
              </span>
            </div>
            <h3>{group.label}</h3>
          </div>
          <button
            type="button"
            className="arch-inspector-close"
            onClick={onClose}
            aria-label="Close subsystem inspector"
            title="Close inspector"
          >
            <X size={16} />
          </button>
        </div>

        {group.description && <p className="arch-inspector-desc">{group.description}</p>}

        {isGroupCollapsed && onExpandGroup && (
          <div className="arch-inspector-actions">
            <button
              type="button"
              className="arch-insp-btn primary"
              onClick={() => onExpandGroup(group.id)}
            >
              <Maximize2 size={14} />
              Expand subsystem
            </button>
          </div>
        )}

        <div className="arch-inspector-section">
          <div className="arch-inspector-sec-head">
            <Layers size={13} />
            <span>Components in {group.label}</span>
          </div>
          <div className="arch-insp-rels">
            {groupComponents.map((item) => (
              <button
                key={item.id}
                type="button"
                className="arch-insp-rel-btn"
                onClick={() => onSelectNode(item.id)}
              >
                <span>{item.label}</span>
                {item.files[0]?.path && (
                  <span className="arch-insp-rel-label mono">
                    {item.files[0].path.split("/").pop()}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      </aside>
    );
  }

  if (!component) return null;

  const incoming = edges.filter((e) => e.target === component.id);
  const outgoing = edges.filter((e) => e.source === component.id);
  const labelFor = (id: string) => allNodes.find((n) => n.id === id)?.label ?? id;
  const primaryFile = component.files[0]?.path;
  const githubRef = commitSha || "HEAD";

  return (
    <aside className="arch-inspector" aria-label={`Inspector for ${component.label}`}>
      <div className="arch-inspector-head">
        <div className="arch-inspector-title-wrap">
          <div className="arch-inspector-badges">
            <span className={`arch-cat-pill cat-${component.category}`}>{group?.label ?? component.category}</span>
            <span className={`arch-evidence-pill ev-${component.evidence}`}>
              {EVIDENCE_LABELS[component.evidence] ?? component.evidence}
            </span>
          </div>
          <h3>{component.label}</h3>
        </div>
        <button
          type="button"
          className="arch-inspector-close"
          onClick={onClose}
          aria-label="Close component inspector"
          title="Close inspector"
        >
          <X size={16} />
        </button>
      </div>

      <p className="arch-inspector-desc">{component.description}</p>

      <div className="arch-inspector-actions">
        <button
          type="button"
          className="arch-insp-btn primary"
          onClick={() => onAskAi(component)}
        >
          <Sparkles size={14} />
          Ask Pulse AI
        </button>
        {primaryFile && (
          <button
            type="button"
            className="arch-insp-btn"
            onClick={() => onViewSource(primaryFile)}
          >
            <Code2 size={14} />
            View source
          </button>
        )}
        {primaryFile && (
          <a
            href={`https://github.com/${repository}/blob/${encodeURIComponent(githubRef)}/${primaryFile}${component.files[0]?.startLine ? `#L${component.files[0].startLine}` : ""}`}
            target="_blank"
            rel="noreferrer"
            className="arch-insp-btn"
          >
            <ExternalLink size={14} />
            Open on GitHub
          </a>
        )}
        <Link
          href={`/dashboard/issues?repo=${encodeURIComponent(repository)}&q=${encodeURIComponent(component.label.split(" ")[0] ?? component.label)}`}
          className="arch-insp-btn"
        >
          <SearchCheck size={14} />
          Find related issues
        </Link>
      </div>

      <div className="arch-inspector-section">
        <div className="arch-inspector-sec-head">
          <GitFork size={13} />
          <span>Path & dependency exploration ({incoming.length + outgoing.length})</span>
        </div>
        <div className="arch-path-pills">
          <button
            type="button"
            className={highlightMode === "neighbors" ? "active" : ""}
            onClick={() => onSetHighlightMode(highlightMode === "neighbors" ? "none" : "neighbors")}
          >
            Connected
          </button>
          <button
            type="button"
            className={highlightMode === "upstream" ? "active" : ""}
            onClick={() => onSetHighlightMode(highlightMode === "upstream" ? "none" : "upstream")}
          >
            Upstream
          </button>
          <button
            type="button"
            className={highlightMode === "downstream" ? "active" : ""}
            onClick={() => onSetHighlightMode(highlightMode === "downstream" ? "none" : "downstream")}
          >
            Downstream
          </button>
          <button
            type="button"
            className={pathTracingActive || highlightMode === "path" ? "active" : ""}
            onClick={onStartPathTrace}
          >
            {pathTracingActive ? "Click target node…" : "Trace path"}
          </button>
          {highlightMode !== "none" && (
            <button type="button" onClick={() => onSetHighlightMode("none")}>
              Reset
            </button>
          )}
        </div>
      </div>

      {component.responsibilities.length > 0 && (
        <div className="arch-inspector-section">
          <div className="arch-inspector-sec-head">
            <Layers size={13} />
            <span>Responsibilities</span>
          </div>
          <ul className="arch-inspector-list">
            {component.responsibilities.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      {component.files.length > 0 && (
        <div className="arch-inspector-section">
          <div className="arch-inspector-sec-head">
            <Code2 size={13} />
            <span>Relevant files ({component.files.length})</span>
          </div>
          <div className="arch-inspector-files">
            {component.files.map((file) => (
              <div key={`${file.path}:${file.startLine ?? 0}`} className="arch-insp-file-row">
                <button
                  type="button"
                  className="arch-insp-file-btn"
                  onClick={() => onViewSource(file.path)}
                  title={`Preview ${file.path}`}
                >
                  <span className="mono">{file.path}</span>
                  {file.startLine && (
                    <span className="arch-insp-lines">
                      L{file.startLine}{file.endLine && file.endLine !== file.startLine ? `–${file.endLine}` : ""}
                    </span>
                  )}
                </button>
                <a
                  href={`https://github.com/${repository}/blob/${encodeURIComponent(githubRef)}/${file.path}${file.startLine ? `#L${file.startLine}` : ""}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Open ${file.path} on GitHub`}
                  className="arch-insp-ext"
                >
                  <ExternalLink size={12} />
                </a>
              </div>
            ))}
          </div>
        </div>
      )}

      {component.directories.length > 0 && (
        <div className="arch-inspector-section">
          <div className="arch-inspector-sec-head">
            <FolderOpen size={13} />
            <span>Directories</span>
          </div>
          <div className="arch-insp-tags">
            {component.directories.map((dir) => (
              <span key={dir} className="arch-insp-tag mono">{dir}</span>
            ))}
          </div>
        </div>
      )}

      {(incoming.length > 0 || outgoing.length > 0) && (
        <div className="arch-inspector-section">
          <div className="arch-inspector-sec-head">
            <MessageSquare size={13} />
            <span>Relationships</span>
          </div>
          <div className="arch-insp-rels">
            {incoming.map((edge) => (
              <button
                key={edge.id}
                type="button"
                className="arch-insp-rel-btn"
                onClick={() => onSelectNode(edge.source)}
              >
                <ArrowDownLeft size={12} />
                <span>{labelFor(edge.source)}</span>
                <span className="arch-insp-rel-label">{edge.label}</span>
              </button>
            ))}
            {outgoing.map((edge) => (
              <button
                key={edge.id}
                type="button"
                className="arch-insp-rel-btn"
                onClick={() => onSelectNode(edge.target)}
              >
                <ArrowUpRight size={12} />
                <span>{labelFor(edge.target)}</span>
                <span className="arch-insp-rel-label">{edge.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
