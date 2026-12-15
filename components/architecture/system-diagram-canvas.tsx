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
  useNodesInitialized,
  useNodesState,
  useReactFlow,
} from "@xyflow/react";
import {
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
  Minimize2,
  Search,
  SlidersHorizontal,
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
  const { group, collapsed, childCount, selected, onToggleCollapse } = data as GroupFlowNodeData;
  return (
    <div
      className={[
        "arch-rf-group",
        `cat-${group.category}`,
        collapsed ? "collapsed" : "expanded",
        selected ? "selected" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <Handle type="target" position={Position.Top} className="arch-rf-handle" />
      <div className="arch-rf-group-head">
        <div className="arch-rf-group-title-row">
          <span className={`arch-rf-icon cat-${group.category}`}>
            <CategoryIcon category={group.category} size={14} />
          </span>
          <span className="arch-rf-group-title" title={group.label}>
            {group.label}
          </span>
        </div>
        <button
          type="button"
          className="arch-rf-group-toggle"
          onClick={(e) => {
            e.stopPropagation();
            onToggleCollapse?.(group.id);
          }}
          aria-expanded={!collapsed}
          aria-label={collapsed ? `Expand ${group.label}` : `Collapse ${group.label}`}
          title={collapsed ? `Expand ${group.label}` : `Collapse ${group.label}`}
        >
          {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
          <span>{collapsed ? "Expand" : "Collapse"}</span>
        </button>
      </div>
      {collapsed && (
        <div className="arch-rf-group-meta">
          <span className="arch-rf-group-count">
            {childCount} component{childCount === 1 ? "" : "s"}
          </span>
        </div>
      )}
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
  const nodesInitialized = useNodesInitialized();

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [direction, setDirection] = useState<LayoutDirection>("DOWN");
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => {
    if (system.groups.length <= 2) return new Set();
    // Keep main subsystem groups expanded on first load; collapse secondary/infra groups
    return new Set(
      system.groups
        .filter((g, idx) => g.category === "infra" || idx >= 3)
        .map((g) => g.id),
    );
  });
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [zoomPct, setZoomPct] = useState(100);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showMinimap, setShowMinimap] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [highlightMode, setHighlightMode] = useState<
    "none" | "neighbors" | "upstream" | "downstream" | "path"
  >("none");
  const [pathTargetId, setPathTargetId] = useState<string | null>(null);
  const [pickingPathTarget, setPickingPathTarget] = useState(false);
  const [layoutNonce, setLayoutNonce] = useState(0);

  const shouldFitRef = useRef(true);
  const pendingFocusGroupRef = useRef<string | null>(null);

  const effectiveCollapsedGroups = useMemo(() => {
    if (!selectedNodeId) return collapsedGroups;
    const comp = system.nodes.find((n) => n.id === selectedNodeId);
    if (!comp || !collapsedGroups.has(comp.groupId)) return collapsedGroups;
    const next = new Set(collapsedGroups);
    next.delete(comp.groupId);
    return next;
  }, [collapsedGroups, selectedNodeId, system.nodes]);

  const toggleGroupCollapse = useCallback((groupId: string) => {
    pendingFocusGroupRef.current = groupId;
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      return next;
    });
    setSelectedGroupId((curr) => (curr === groupId ? null : curr));
  }, []);

  // Compute ELK hierarchical layout
  useEffect(() => {
    let cancelled = false;
    computeElkArchitectureLayout({
      system,
      direction,
      collapsedGroupIds: effectiveCollapsedGroups,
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
    });
    return () => {
      cancelled = true;
    };
  }, [system, direction, effectiveCollapsedGroups, layoutNonce, setNodes, setEdges, toggleGroupCollapse]);

  // Frame the start of the flow at readable zoom (~0.85-1.0), centered horizontally
  useEffect(() => {
    if (!nodesInitialized || nodes.length === 0) return;

    if (shouldFitRef.current) {
      shouldFitRef.current = false;
      requestAnimationFrame(() => {
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        for (const n of nodes) {
          if (n.parentId) continue;
          const w = Number(n.style?.width ?? 248);
          minX = Math.min(minX, n.position.x);
          maxX = Math.max(maxX, n.position.x + w);
          minY = Math.min(minY, n.position.y);
        }
        if (Number.isFinite(minX)) {
          const vpWidth = wrapRef.current?.clientWidth ?? 1100;
          const vpHeight = wrapRef.current?.clientHeight ?? 560;
          const graphW = Math.max(280, maxX - minX);
          const widthFit = (vpWidth - 48) / graphW;
          const minReadable = vpWidth < 520 ? 0.65 : 0.84;
          const targetZoom = Math.min(1.0, Math.max(minReadable, Math.min(0.95, widthFit)));
          const centerX = (minX + maxX) / 2;
          const centerY = minY + vpHeight / (2 * targetZoom) - 24;
          setCenter(centerX, centerY, { zoom: targetZoom, duration: 220 });
          setTimeout(() => setZoomPct(Math.round(getZoom() * 100)), 240);
        }
      });
      return;
    }

    if (pendingFocusGroupRef.current) {
      const grpKey = `grp__${pendingFocusGroupRef.current}`;
      pendingFocusGroupRef.current = null;
      const rfGroup = nodes.find((n) => n.id === grpKey);
      if (rfGroup) {
        const w = Number(rfGroup.style?.width ?? 300);
        const h = Number(rfGroup.style?.height ?? 180);
        const currentZoom = Math.min(1.05, Math.max(0.55, getZoom()));
        setCenter(rfGroup.position.x + w / 2, rfGroup.position.y + h / 2, {
          zoom: currentZoom,
          duration: 240,
        });
      }
    }
  }, [nodesInitialized, nodes, fitView, getZoom, setCenter]);

  // Re-fit on container resize or fullscreen toggle
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let timer: number | undefined;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (nodes.length > 0) {
          fitView({ padding: 0.14, duration: 180, maxZoom: 1.15 });
          setZoomPct(Math.round(getZoom() * 100));
        }
      }, 160);
    });
    observer.observe(el);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [isFullscreen, nodes.length, fitView, getZoom]);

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
      if (n.type === "subsystemGroup") {
        const grp = (n.data as GroupFlowNodeData).group;
        return {
          ...n,
          data: {
            ...n.data,
            selected: grp.id === selectedGroupId,
          },
        };
      }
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
  }, [nodes, selectedNodeId, selectedGroupId, highlightSet, issueHighlight]);

  const showAllEdgeLabels = edges.length <= 24;

  const styledEdges = useMemo(() => {
    return edges.map((e) => {
      const isGroupSelected =
        selectedGroupId &&
        (e.source === `grp__${selectedGroupId}` || e.target === `grp__${selectedGroupId}`);
      const isHit = Boolean((highlightSet && highlightSet.edgeIds.has(e.id)) || isGroupSelected);
      const isDimmed = Boolean(selectedNodeId && highlightSet && !isHit);
      const isHovered = hoveredEdgeId === e.id;
      const showLabel = showAllEdgeLabels || isHit || isHovered;
      const origLabel = String((e.data as { originalLabel?: string })?.originalLabel ?? e.label ?? "");
      return {
        ...e,
        label: showLabel ? origLabel : undefined,
        animated: Boolean(selectedNodeId && highlightMode !== "none" && isHit),
        className: isHit || isHovered ? "arch-rf-edge active" : isDimmed ? "arch-rf-edge dimmed" : "arch-rf-edge",
      };
    });
  }, [edges, selectedNodeId, selectedGroupId, highlightSet, highlightMode, hoveredEdgeId, showAllEdgeLabels]);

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
        pendingFocusGroupRef.current = targetComp.groupId;
        setCollapsedGroups((prev) => {
          const next = new Set(prev);
          next.delete(targetComp.groupId);
          return next;
        });
      }
      setSelectedGroupId(null);
      onSelectNodeId(nodeId);
      setSearchOpen(false);
      setTimeout(() => {
        const rfNode = nodes.find((n) => n.id === nodeId);
        if (!rfNode) return;
        const parent = rfNode.parentId ? nodes.find((p) => p.id === rfNode.parentId) : null;
        const x = rfNode.position.x + (parent?.position.x ?? 0) + 108;
        const y = rfNode.position.y + (parent?.position.y ?? 0) + 41;
        setCenter(x, y, { zoom: Math.max(0.85, Math.min(1.1, getZoom())), duration: 280 });
      }, 120);
    },
    [system.nodes, collapsedGroups, onSelectNodeId, nodes, setCenter, getZoom],
  );

  // Fullscreen & Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isFullscreen) setIsFullscreen(false);
        else if (pickingPathTarget) setPickingPathTarget(false);
        else if (searchOpen) setSearchOpen(false);
        else if (viewMenuOpen) setViewMenuOpen(false);
        else if (exportOpen) setExportOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isFullscreen, pickingPathTarget, searchOpen, viewMenuOpen, exportOpen]);

  const selectedComponent = useMemo(
    () => system.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [system.nodes, selectedNodeId],
  );
  const selectedGroup = useMemo(() => {
    if (selectedComponent) return system.groups.find((g) => g.id === selectedComponent.groupId);
    if (selectedGroupId) return system.groups.find((g) => g.id === selectedGroupId);
    return undefined;
  }, [system.groups, selectedComponent, selectedGroupId]);

  const selectedGroupComponents = useMemo(
    () => (selectedGroup ? system.nodes.filter((n) => n.groupId === selectedGroup.id) : []),
    [system.nodes, selectedGroup],
  );

  const currentTheme = (): "dark" | "light" =>
    typeof document !== "undefined" && document.documentElement.dataset.theme === "light" ? "light" : "dark";

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore
    }
  };

  const inspectorOpen = Boolean(selectedComponent || selectedGroup);

  return (
    <div ref={wrapRef} className={`arch-canvas-shell ${isFullscreen ? "fullscreen" : ""}`}>
      {/* Simplified Floating Toolbar */}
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

        <div className="arch-toolbar-actions">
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
              onClick={() => {
                fitView({ padding: 0.14, duration: 220, maxZoom: 1.15 });
                setTimeout(() => setZoomPct(Math.round(getZoom() * 100)), 240);
              }}
              title="Fit to view"
              aria-label="Fit to view"
            >
              <Expand size={14} />
              <span className="arch-btn-label">Fit</span>
            </button>
          </div>

          <div className="arch-export-wrap">
            <button
              type="button"
              className="arch-export-trigger"
              onClick={() => {
                setViewMenuOpen((v) => !v);
                setExportOpen(false);
              }}
              aria-expanded={viewMenuOpen}
              aria-label="View options"
              title="View options"
            >
              <SlidersHorizontal size={14} />
              <span>View</span>
            </button>
            {viewMenuOpen && (
              <div className="arch-export-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    shouldFitRef.current = true;
                    setDirection("DOWN");
                    setViewMenuOpen(false);
                  }}
                >
                  {direction === "DOWN" ? <Check size={12} /> : null}
                  Top to bottom
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    shouldFitRef.current = true;
                    setDirection("RIGHT");
                    setViewMenuOpen(false);
                  }}
                >
                  {direction === "RIGHT" ? <Check size={12} /> : null}
                  Left to right
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    shouldFitRef.current = true;
                    setCollapsedGroups(new Set());
                    setViewMenuOpen(false);
                  }}
                >
                  Expand all
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    shouldFitRef.current = true;
                    setCollapsedGroups(new Set(system.groups.map((g) => g.id)));
                    onSelectNodeId(null);
                    setViewMenuOpen(false);
                  }}
                >
                  Collapse all
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    shouldFitRef.current = true;
                    setLayoutNonce((n) => n + 1);
                    setViewMenuOpen(false);
                  }}
                >
                  Reset layout
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowMinimap((v) => !v);
                    setViewMenuOpen(false);
                  }}
                >
                  {showMinimap ? <Check size={12} /> : null}
                  Minimap
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className={`arch-export-trigger ${isFullscreen ? "active" : ""}`}
            onClick={() => setIsFullscreen((v) => !v)}
            title={isFullscreen ? "Exit fullscreen (Esc)" : "Fullscreen"}
            aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Expand size={14} />}
          </button>

          <div className="arch-export-wrap">
            <button
              type="button"
              className="arch-export-trigger"
              onClick={() => {
                setExportOpen((v) => !v);
                setViewMenuOpen(false);
              }}
              aria-expanded={exportOpen}
              aria-label="Export diagram"
              title="Export diagram"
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
            onEdgeMouseEnter={(_, edge) => setHoveredEdgeId(edge.id)}
            onEdgeMouseLeave={() => setHoveredEdgeId(null)}
            onNodeClick={(_, node) => {
              setViewMenuOpen(false);
              setExportOpen(false);
              if (node.type === "subsystemGroup") {
                const rawGroupId = node.id.replace(/^grp__/, "");
                onSelectNodeId(null);
                setSelectedGroupId(rawGroupId);
                return;
              }
              if (node.type !== "componentNode") return;
              if (pickingPathTarget && selectedNodeId && node.id !== selectedNodeId) {
                setPathTargetId(node.id);
                setHighlightMode("path");
                setPickingPathTarget(false);
                return;
              }
              setPickingPathTarget(false);
              setSelectedGroupId(null);
              onSelectNodeId(node.id);
            }}
            onPaneClick={() => {
              setSearchOpen(false);
              setViewMenuOpen(false);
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

        {inspectorOpen && (
          <ComponentInspector
            repository={system.repository}
            commitSha={system.commitSha}
            component={selectedComponent}
            group={selectedGroup}
            groupComponents={selectedGroupComponents}
            isGroupCollapsed={Boolean(selectedGroup && effectiveCollapsedGroups.has(selectedGroup.id))}
            onExpandGroup={(groupId) => toggleGroupCollapse(groupId)}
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
              setSelectedGroupId(null);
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
