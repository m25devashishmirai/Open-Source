import ELK, { type ElkNode } from "elkjs/lib/elk.bundled.js";
import { MarkerType, type Edge, type Node } from "@xyflow/react";
import type {
  ArchitectureComponentEdge,
  ArchitectureComponentNode,
  ArchitectureGroup,
  SystemDiagramData,
} from "@/types/architecture";

export type LayoutDirection = "DOWN" | "RIGHT";

const elk = new ELK();

export interface GroupFlowNodeData extends Record<string, unknown> {
  group: ArchitectureGroup;
  collapsed: boolean;
  childCount: number;
  selected?: boolean;
  dimmed?: boolean;
  highlighted?: boolean;
  onToggleCollapse: (groupId: string) => void;
}

export interface ComponentFlowNodeData extends Record<string, unknown> {
  component: ArchitectureComponentNode;
  selected: boolean;
  dimmed: boolean;
  highlighted: boolean;
  issueMatch?: "exact" | "inferred";
}

const COMP_W = 216;
const COMP_H = 82;
const GRID_COLS = 2;
const GRID_GAP_X = 16;
const GRID_GAP_Y = 14;
const GROUP_PAD_X = 18;
const GROUP_PAD_TOP = 56;
const GROUP_PAD_BOTTOM = 18;

export function estimateComponentSize(): { width: number; height: number } {
  return { width: COMP_W, height: COMP_H };
}

export async function computeElkArchitectureLayout(params: {
  system: SystemDiagramData;
  direction: LayoutDirection;
  collapsedGroupIds: Set<string>;
}): Promise<{
  nodes: Node[];
  edges: Edge[];
}> {
  const { system, direction, collapsedGroupIds } = params;
  const nodesByGroup = new Map<string, ArchitectureComponentNode[]>();

  for (const comp of system.nodes) {
    const list = nodesByGroup.get(comp.groupId) ?? [];
    list.push(comp);
    nodesByGroup.set(comp.groupId, list);
  }

  const activeGroups = system.groups.filter((g) => (nodesByGroup.get(g.id)?.length ?? 0) > 0);
  const nodeToEffectiveTarget = new Map<string, string>();
  const childGridPositions = new Map<string, { x: number; y: number }>();

  const elkChildren: ElkNode[] = activeGroups.map((group) => {
    const children = nodesByGroup.get(group.id) ?? [];
    const isCollapsed = collapsedGroupIds.has(group.id);
    const groupId = `grp__${group.id}`;

    if (isCollapsed) {
      for (const child of children) nodeToEffectiveTarget.set(child.id, groupId);
      return {
        id: groupId,
        width: 248,
        height: 98,
      };
    }

    for (const child of children) nodeToEffectiveTarget.set(child.id, child.id);

    const cols = children.length === 1 ? 1 : GRID_COLS;
    const rows = Math.ceil(children.length / cols);
    const groupW = GROUP_PAD_X * 2 + cols * COMP_W + Math.max(0, cols - 1) * GRID_GAP_X;
    const groupH = GROUP_PAD_TOP + GROUP_PAD_BOTTOM + rows * COMP_H + Math.max(0, rows - 1) * GRID_GAP_Y;

    children.forEach((comp, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      childGridPositions.set(comp.id, {
        x: GROUP_PAD_X + col * (COMP_W + GRID_GAP_X),
        y: GROUP_PAD_TOP + row * (COMP_H + GRID_GAP_Y),
      });
    });

    return {
      id: groupId,
      width: groupW,
      height: groupH,
    };
  });

  const edgeKeys = new Set<string>();
  const validEdges: {
    id: string;
    source: string;
    target: string;
    original: ArchitectureComponentEdge;
  }[] = [];

  for (const edge of system.edges) {
    const src = nodeToEffectiveTarget.get(edge.source);
    const tgt = nodeToEffectiveTarget.get(edge.target);
    if (!src || !tgt || src === tgt) continue;
    const dedupe = `${src}->${tgt}`;
    if (edgeKeys.has(dedupe)) continue;
    edgeKeys.add(dedupe);
    validEdges.push({ id: edge.id, source: src, target: tgt, original: edge });
  }

  // Also map edges between expanded child nodes onto ELK top-level group IDs when laying out groups
  const targetToTopLevel = new Map<string, string>();
  for (const group of activeGroups) {
    const groupId = `grp__${group.id}`;
    targetToTopLevel.set(groupId, groupId);
    for (const child of nodesByGroup.get(group.id) ?? []) {
      targetToTopLevel.set(child.id, groupId);
    }
  }

  const elkEdgesSeen = new Set<string>();
  const elkEdges: { id: string; sources: string[]; targets: string[] }[] = [];
  for (const e of validEdges) {
    const sTop = targetToTopLevel.get(e.source);
    const tTop = targetToTopLevel.get(e.target);
    if (!sTop || !tTop || sTop === tTop) continue;
    const key = `${sTop}->${tTop}`;
    if (elkEdgesSeen.has(key)) continue;
    elkEdgesSeen.add(key);
    elkEdges.push({ id: `elk_${e.id}`, sources: [sTop], targets: [tTop] });
  }

  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": direction,
      "elk.spacing.nodeNode": "36",
      "elk.layered.spacing.nodeNodeBetweenLayers": "64",
      "elk.layered.cycleBreaking.strategy": "GREEDY",
      "elk.edgeRouting": "ORTHOGONAL",
    },
    children: elkChildren,
    edges: elkEdges,
  };

  const laidOut = await elk.layout(graph);
  const flowNodes: Node[] = [];

  for (const elkGroup of laidOut.children ?? []) {
    const rawGroupId = elkGroup.id.replace(/^grp__/, "");
    const group = activeGroups.find((g) => g.id === rawGroupId);
    if (!group) continue;
    const groupChildren = nodesByGroup.get(group.id) ?? [];
    const isCollapsed = collapsedGroupIds.has(group.id);

    flowNodes.push({
      id: elkGroup.id,
      type: "subsystemGroup",
      position: { x: elkGroup.x ?? 0, y: elkGroup.y ?? 0 },
      style: {
        width: elkGroup.width ?? 248,
        height: elkGroup.height ?? 98,
      },
      data: {
        group,
        collapsed: isCollapsed,
        childCount: groupChildren.length,
      },
      draggable: true,
      selectable: isCollapsed,
    });

    if (!isCollapsed) {
      for (const comp of groupChildren) {
        const pos = childGridPositions.get(comp.id) ?? { x: GROUP_PAD_X, y: GROUP_PAD_TOP };
        flowNodes.push({
          id: comp.id,
          type: "componentNode",
          parentId: elkGroup.id,
          extent: "parent",
          position: pos,
          style: {
            width: COMP_W,
            height: COMP_H,
          },
          data: {
            component: comp,
          },
          draggable: true,
        });
      }
    }
  }

  const flowEdges: Edge[] = validEdges.map((e) => {
    const isVerified = e.original.evidence === "verified" || e.original.evidence === "documented";
    const strokeColor = isVerified ? "var(--accent)" : "var(--muted)";
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      label: e.original.label,
      type: "smoothstep",
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: 16,
        height: 16,
        color: isVerified ? "#927DFF" : "#858896",
      },
      data: {
        evidence: e.original.evidence,
        edgeType: e.original.type,
        originalLabel: e.original.label,
      },
      style: {
        stroke: strokeColor,
        strokeDasharray: isVerified ? undefined : "5 4",
        strokeWidth: isVerified ? 2 : 1.5,
      },
    };
  });

  return { nodes: flowNodes, edges: flowEdges };
}

export function computeGraphHighlightSet(
  edges: ArchitectureComponentEdge[],
  startNodeId: string,
  mode: "neighbors" | "upstream" | "downstream" | "path",
  targetNodeId?: string,
): { nodeIds: Set<string>; edgeIds: Set<string> } {
  const nodeIds = new Set<string>([startNodeId]);
  const edgeIds = new Set<string>();

  if (mode === "neighbors") {
    for (const e of edges) {
      if (e.source === startNodeId || e.target === startNodeId) {
        nodeIds.add(e.source);
        nodeIds.add(e.target);
        edgeIds.add(e.id);
      }
    }
    return { nodeIds, edgeIds };
  }

  if (mode === "downstream" || mode === "upstream") {
    const queue = [startNodeId];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const e of edges) {
        if (mode === "downstream" && e.source === current) {
          edgeIds.add(e.id);
          if (!nodeIds.has(e.target)) {
            nodeIds.add(e.target);
            queue.push(e.target);
          }
        } else if (mode === "upstream" && e.target === current) {
          edgeIds.add(e.id);
          if (!nodeIds.has(e.source)) {
            nodeIds.add(e.source);
            queue.push(e.source);
          }
        }
      }
    }
    return { nodeIds, edgeIds };
  }

  if (mode === "path" && targetNodeId) {
    const parent = new Map<string, { prev: string; edgeId: string }>();
    const visited = new Set<string>([startNodeId]);
    const queue = [startNodeId];

    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (curr === targetNodeId) break;
      for (const e of edges) {
        const next = e.source === curr ? e.target : e.target === curr ? e.source : null;
        if (next && !visited.has(next)) {
          visited.add(next);
          parent.set(next, { prev: curr, edgeId: e.id });
          queue.push(next);
        }
      }
    }

    if (visited.has(targetNodeId)) {
      let step = targetNodeId;
      while (step !== startNodeId) {
        const link = parent.get(step);
        if (!link) break;
        nodeIds.add(step);
        edgeIds.add(link.edgeId);
        step = link.prev;
      }
    }
  }

  return { nodeIds, edgeIds };
}
