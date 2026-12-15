"use client";

import "@xyflow/react/dist/style.css";

import {
  Background,
  BackgroundVariant,
  type Edge,
  Handle,
  MiniMap,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from "@xyflow/react";
import {
  ArrowDownUp,
  ArrowRightLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  Database,
  Download,
  Expand,
  FolderGit2,
  Globe,
  Layers,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  RotateCcw,
  Search,
  Shrink,
  Terminal,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  computeElkArchitectureLayout,
  computeGraphHighlightSet,
  type ComponentFlowNodeData,
  type GroupFlowNodeData,
  type LayoutDirection,
} from "@/lib/architecture/elk-layout";
import {
  buildArchitectureSvgString,
  downloadSvgAsPng,
  triggerTextDownload,
} from "@/lib/architecture/export";
import type {
  ArchitectureComponentNode,
  ArchitectureIssueHighlight,
  ArchitectureSemanticCategory,
  SystemDiagramData,
} from "@/types/architecture";
import { ComponentInspector } from "./component-inspector";

function CategoryIcon({ category, size = 14 }: { category: ArchitectureSemanticCategory; size?: number }) {
  switch (category) {
    case "api":
      return <Globe size={size} />;
    case "data":
      return <Database size={size} />;
    case "infra":
      return <Terminal size={size} />;
    case "ui":
      return <Layers size={size} />;
    case "external":
      return <FolderGit2 size={size} />;
    default:
      return <Cpu size={size} />;
  }
}

function SubsystemGroupNode({ data }: NodeProps) {
  const { group, collapsed, childCount, onToggleCollapse } = data as GroupFlowNodeData;
  return (
    <div className={`arch-rf-group cat-${group.category} ${collapsed ? "collapsed" : ""}`}>
      <Handle type="target" position={Position.Top} className="arch-rf-handle" />
      <div className="arch-rf-group-head">
        <button
          type="button"
          className="arch-rf-group-toggle"
          onClick={(e) => {
            e.stopPropagation();
            onToggleCollapse?.(group.id);
          }}
          aria-expanded={!collapsed}
          title={collapsed ? `Expand ${group.label}` : `Collapse ${group.label}`}
        >
          {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
          <span>{group.label}</span>
          <span className="arch-rf-group-count">{childCount}</span>
        </button>
      </div>
      <Handle type="source" position={Position.Bottom} className="arch-rf-handle" />
    </div>
  );
}

function ComponentCardNode({ data }: NodeProps) {
  const { component, selected, dimmed, highlighted, issueMatch } = data as ComponentFlowNodeData;
  const primaryFile = component.files[0]?.path ? component.files[0].path.split("/").pop() : null;

  return (
    <div
      className={[
        "arch-rf-node",
        `cat-${component.category}`,
        selected ? "selected" : "",
        highlighted ? "highlighted" : "",
        dimmed ? "dimmed" : "",
        issueMatch ? `issue-${issueMatch}` : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <Handle type="target" position={Position.Top} className="arch-rf-handle" />
      <div className="arch-rf-node-top">
        <span className={`arch-rf-icon cat-${component.category}`}>
          <CategoryIcon category={component.category} size={13} />
        </span>
        <span className="arch-rf-title" title={component.label}>
          {component.label}
        </span>
        {typeof component.childCount === "number" && component.childCount > 0 && (
          <span className="arch-rf-count" title={`${component.childCount} files`}>
            {component.childCount}
          </span>
        )}
      </div>
      {primaryFile && (
        <div className="arch-rf-file mono" title={component.files[0]?.path}>
          {primaryFile}
        </div>
      )}
      <Handle type="source" position={Position.Bottom} className="arch-rf-handle" />
    </div>
  );
}

const nodeTypes = {
  subsystemGroup: SubsystemGroupNode,
  componentNode: ComponentCardNode,
};

interface SystemDiagramInnerProps {
  system: SystemDiagramData;
  selectedNodeId: string | null;
  onSelectNodeId: (id: string | null) => void;
  issueHighlight?: ArchitectureIssueHighlight | null;
  onViewSource: (path: string) => void;
  onAskAi: (component: ArchitectureComponentNode) => void;
}

function SystemDiagramInner({
  system,
  selectedNodeId,
  onSelectNodeId,
  issueHighlight,
  onViewSource,
  onAskAi,
}: SystemDiagramInnerProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const { zoomIn, zoomOut, fitView, getZoom, setCenter } = useReactFlow();

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [direction, setDirection] = useState<LayoutDirection>("DOWN");
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [zoomPct, setZoomPct] = useState(100);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showMinimap, setShowMinimap] = useState(() => system.nodes.length >= 10);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [highlightMode, setHighlightMode] = useState<
    "none" | "neighbors" | "upstream" | "downstream" | "path"
  >("none");
  const [pathTargetId, setPathTargetId] = useState<string | null>(null);
  const [pickingPathTarget, setPickingPathTarget] = useState(false);
  const [layoutNonce, setLayoutNonce] = useState(0);

  const toggleGroupCollapse = useCallback((groupId: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  }, []);

  // Compute ELK hierarchical layout
  useEffect(() => {
    let cancelled = false;
    computeElkArchitectureLayout({
      system,
      direction,
      collapsedGroupIds: collapsedGroups,
    }).then(({ nodes: laidOutNodes, edges: laidOutEdges }) => {
      if (cancelled) return;
      setNodes(
        laidOutNodes.map((n) =>
          n.type === "subsystemGroup"
            ? { ...n, data: { ...n.data, onToggleCollapse: toggleGroupCollapse } }
            : n,
        ),
      );
      setEdges(laidOutEdges);
      requestAnimationFrame(() => {
        fitView({ padding: 0.14, duration: 240 });
        setZoomPct(Math.round(getZoom() * 100));
      });
    });
    return () => {
      cancelled = true;
    };
  }, [system, direction, collapsedGroups, layoutNonce, setNodes, setEdges, fitView, getZoom, toggleGroupCollapse]);

  // Compute active highlight sets
  const highlightSet = useMemo(() => {
    if (!selectedNodeId) return null;
    if (highlightMode === "none") {
      return computeGraphHighlightSet(system.edges, selectedNodeId, "neighbors");
    }
    return computeGraphHighlightSet(
      system.edges,
      selectedNodeId,
      highlightMode,
      pathTargetId ?? undefined,
    );
  }, [selectedNodeId, highlightMode, pathTargetId, system.edges]);

  // Apply selection, dimming, and issue highlight styling reactively
  const styledNodes = useMemo(() => {
    return nodes.map((n) => {
      if (n.type !== "componentNode") return n;
      const comp = (n.data as ComponentFlowNodeData).component;
      const isSelected = comp.id === selectedNodeId;
      const isHighlighted = Boolean(highlightSet && highlightSet.nodeIds.has(comp.id));
      const isDimmed = Boolean(selectedNodeId && highlightSet && !isHighlighted);
      const issueMatch = issueHighlight?.exactNodeIds.includes(comp.id)
        ? "exact"
        : issueHighlight?.inferredNodeIds.includes(comp.id)
          ? "inferred"
          : undefined;
      return {
        ...n,
        data: {
          ...n.data,
          selected: isSelected,
          highlighted: isHighlighted,
          dimmed: isDimmed,
          issueMatch,
        },
      };
    });
  }, [nodes, selectedNodeId, highlightSet, issueHighlight]);

  const styledEdges = useMemo(() => {
    return edges.map((e) => {
      const isHit = Boolean(highlightSet && highlightSet.edgeIds.has(e.id));
      const isDimmed = Boolean(selectedNodeId && highlightSet && !isHit);
      return {
        ...e,
        animated: Boolean(selectedNodeId && highlightMode !== "none" && isHit),
        className: isHit ? "arch-rf-edge active" : isDimmed ? "arch-rf-edge dimmed" : "arch-rf-edge",
      };
    });
  }, [edges, selectedNodeId, highlightSet, highlightMode]);

  // Search matches
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return system.nodes
      .filter((n) => {
        const grp = system.groups.find((g) => g.id === n.groupId)?.label ?? "";
        return (
          n.label.toLowerCase().includes(q) ||
          n.description.toLowerCase().includes(q) ||
          grp.toLowerCase().includes(q) ||
          n.directories.some((d) => d.toLowerCase().includes(q)) ||
          n.files.some((f) => f.path.toLowerCase().includes(q)) ||
          (n.technologies ?? []).some((t) => t.toLowerCase().includes(q))
        );
      })
      .slice(0, 8);
  }, [searchQuery, system.nodes, system.groups]);

  const focusNodeById = useCallback(
    (nodeId: string) => {
      const targetComp = system.nodes.find((n) => n.id === nodeId);
      if (!targetComp) return;
      if (collapsedGroups.has(targetComp.groupId)) {
        setCollapsedGroups((prev) => {
          const next = new Set(prev);
          next.delete(targetComp.groupId);
          return next;
        });
      }
      onSelectNodeId(nodeId);
      setSearchOpen(false);
      setTimeout(() => {
        const rfNode = nodes.find((n) => n.id === nodeId);
        if (!rfNode) return;
        const parent = rfNode.parentId ? nodes.find((p) => p.id === rfNode.parentId) : null;
        const x = rfNode.position.x + (parent?.position.x ?? 0) + 110;
        const y = rfNode.position.y + (parent?.position.y ?? 0) + 38;
        setCenter(x, y, { zoom: 1.05, duration: 320 });
      }, 90);
    },
    [system.nodes, collapsedGroups, onSelectNodeId, nodes, setCenter],
  );

  // Fullscreen & Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isFullscreen) setIsFullscreen(false);
        else if (pickingPathTarget) setPickingPathTarget(false);
        else if (searchOpen) setSearchOpen(false);
        else if (exportOpen) setExportOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isFullscreen, pickingPathTarget, searchOpen, exportOpen]);

  const selectedComponent = useMemo(
    () => system.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [system.nodes, selectedNodeId],
  );
  const selectedGroup = useMemo(
    () => (selectedComponent ? system.groups.find((g) => g.id === selectedComponent.groupId) : undefined),
    [system.groups, selectedComponent],
  );

  const currentTheme = (): "dark" | "light" =>
    typeof document !== "undefined" && document.documentElement.dataset.theme === "light" ? "light" : "dark";

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div ref={wrapRef} className={`arch-canvas-shell ${isFullscreen ? "fullscreen" : ""}`}>
      {/* Floating Toolbar */}
      <div className="arch-canvas-toolbar" role="toolbar" aria-label="Architecture diagram controls">
        <div className="arch-search-wrap">
          <Search size={14} className="arch-search-icon" />
          <input
            type="search"
            value={searchQuery}
            onFocus={() => setSearchOpen(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchOpen(true);
            }}
            placeholder="Search components, files, tech…"
            aria-label="Search architecture components"
          />
          {searchOpen && searchQuery.trim().length > 0 && (
            <div className="arch-search-dropdown" role="listbox">
              {searchResults.length === 0 ? (
                <div className="arch-search-empty">No matching components in this repository.</div>
              ) : (
                searchResults.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={item.id === selectedNodeId}
                    onClick={() => focusNodeById(item.id)}
                  >
                    <span className="arch-search-item-title">{item.label}</span>
                    {item.files[0]?.path && (
                      <span className="arch-search-item-path mono">{item.files[0].path}</span>
                    )}
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <div className="arch-toolbar-group">
          <button type="button" onClick={() => zoomOut()} title="Zoom out" aria-label="Zoom out">
            <ZoomOut size={14} />
          </button>
          <span className="arch-zoom-readout" aria-live="polite">
            {zoomPct}%
          </span>
          <button type="button" onClick={() => zoomIn()} title="Zoom in" aria-label="Zoom in">
            <ZoomIn size={14} />
          </button>
          <button
            type="button"
            onClick={() => fitView({ padding: 0.14, duration: 240 })}
            title="Fit diagram to screen"
            aria-label="Fit to screen"
          >
            <Expand size={14} />
          </button>
          <button
            type="button"
            onClick={() => setLayoutNonce((n) => n + 1)}
            title="Reset layout"
            aria-label="Reset layout"
          >
            <RotateCcw size={14} />
          </button>
        </div>

        <div className="arch-toolbar-group">
          <button
            type="button"
            onClick={() => setDirection((d) => (d === "DOWN" ? "RIGHT" : "DOWN"))}
            title={`Switch layout direction (currently ${direction === "DOWN" ? "Top-to-Bottom" : "Left-to-Right"})`}
            aria-label="Change layout direction"
          >
            {direction === "DOWN" ? <ArrowDownUp size={14} /> : <ArrowRightLeft size={14} />}
            <span className="arch-btn-label">{direction === "DOWN" ? "TB" : "LR"}</span>
          </button>
          <button
            type="button"
            onClick={() => setCollapsedGroups(new Set())}
            title="Expand all subsystems"
            aria-label="Expand all"
          >
            <Maximize2 size={14} />
          </button>
          <button
            type="button"
            onClick={() => setCollapsedGroups(new Set(system.groups.map((g) => g.id)))}
            title="Collapse all subsystems"
            aria-label="Collapse all"
          >
            <Shrink size={14} />
          </button>
          <button
            type="button"
            className={showMinimap ? "active" : ""}
            onClick={() => setShowMinimap((v) => !v)}
            title="Toggle minimap"
            aria-label="Toggle minimap"
          >
            <MapIcon size={14} />
          </button>
          <button
            type="button"
            className={isFullscreen ? "active" : ""}
            onClick={() => setIsFullscreen((v) => !v)}
            title={isFullscreen ? "Exit fullscreen (Esc)" : "Fullscreen"}
            aria-label="Toggle fullscreen"
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Expand size={14} />}
          </button>
        </div>

        <div className="arch-export-wrap">
          <button
            type="button"
            className="arch-export-trigger"
            onClick={() => setExportOpen((v) => !v)}
            aria-expanded={exportOpen}
          >
            <Download size={14} />
            <span>Export</span>
          </button>
          {exportOpen && (
            <div className="arch-export-menu" role="menu">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const svg = buildArchitectureSvgString({ system, nodes, edges, theme: currentTheme() });
                  triggerTextDownload(`${system.repository.replace("/", "-")}-architecture.svg`, svg, "image/svg+xml");
                  setExportOpen(false);
                }}
              >
                Download SVG
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const svg = buildArchitectureSvgString({ system, nodes, edges, theme: currentTheme() });
                  void downloadSvgAsPng(`${system.repository.replace("/", "-")}-architecture.png`, svg);
                  setExportOpen(false);
                }}
              >
                Download PNG
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  void copyText("mermaid", system.mermaid);
                  setExportOpen(false);
                }}
              >
                {copiedKey === "mermaid" ? <Check size={12} /> : null}
                Copy Mermaid
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  triggerTextDownload(`${system.repository.replace("/", "-")}-architecture.mmd`, system.mermaid, "text/plain");
                  setExportOpen(false);
                }}
              >
                Download Mermaid (.mmd)
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const url = new URL(window.location.href);
                  url.searchParams.set("repo", system.repository);
                  url.searchParams.set("view", "system");
                  if (selectedNodeId) url.searchParams.set("component", selectedNodeId);
                  else url.searchParams.delete("component");
                  void copyText("link", url.toString());
                  setExportOpen(false);
                }}
              >
                Copy shareable link
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Canvas + Inspector */}
      <div className="arch-canvas-workspace">
        <div className="arch-rf-viewport">
          <ReactFlow
            style={{ background: "var(--surface)" }}
            nodes={styledNodes}
            edges={styledEdges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            nodeTypes={nodeTypes}
            onMoveEnd={(_, viewport) => setZoomPct(Math.round(viewport.zoom * 100))}
            onNodeClick={(_, node) => {
              if (node.type !== "componentNode") return;
              if (pickingPathTarget && selectedNodeId && node.id !== selectedNodeId) {
                setPathTargetId(node.id);
                setHighlightMode("path");
                setPickingPathTarget(false);
                return;
              }
              setPickingPathTarget(false);
              onSelectNodeId(node.id);
            }}
            onPaneClick={() => {
              setSearchOpen(false);
              setExportOpen(false);
              setPickingPathTarget(false);
            }}
            minZoom={0.25}
            maxZoom={2.0}
            fitView
            proOptions={{ hideAttribution: true }}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} className="arch-rf-dots" />
            {showMinimap && (
              <MiniMap
                pannable
                zoomable
                className="arch-rf-minimap"
                nodeStrokeWidth={2}
              />
            )}
          </ReactFlow>

          {/* Compact accessible legend */}
          <div className="arch-canvas-legend" aria-label="Architecture edge legend">
            <span>
              <i className="arch-leg-line solid" /> Verified / documented
            </span>
            <span>
              <i className="arch-leg-line dashed" /> Inferred / external
            </span>
          </div>
        </div>

        {selectedComponent && (
          <ComponentInspector
            repository={system.repository}
            commitSha={system.commitSha}
            component={selectedComponent}
            group={selectedGroup}
            allNodes={system.nodes}
            edges={system.edges}
            highlightMode={highlightMode}
            onSetHighlightMode={(mode) => {
              setHighlightMode(mode);
              setPickingPathTarget(false);
              if (mode !== "path") setPathTargetId(null);
            }}
            onStartPathTrace={() => setPickingPathTarget((v) => !v)}
            pathTracingActive={pickingPathTarget}
            onSelectNode={(id) => focusNodeById(id)}
            onViewSource={onViewSource}
            onAskAi={onAskAi}
            onClose={() => {
              onSelectNodeId(null);
              setHighlightMode("none");
              setPathTargetId(null);
              setPickingPathTarget(false);
            }}
          />
        )}
      </div>
    </div>
  );
}

export function SystemDiagramCanvas(props: SystemDiagramInnerProps) {
  return (
    <ReactFlowProvider>
      <SystemDiagramInner {...props} />
    </ReactFlowProvider>
  );
}
