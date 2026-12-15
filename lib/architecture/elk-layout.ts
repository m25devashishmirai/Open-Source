import ELK, { type ElkNode } from "elkjs/lib/elk.bundled.js";
import type { Edge, Node } from "@xyflow/react";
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
  onToggleCollapse: (groupId: string) => void;
}

export interface ComponentFlowNodeData extends Record<string, unknown> {
  component: ArchitectureComponentNode;
  selected: boolean;
  dimmed: boolean;
  highlighted: boolean;
  issueMatch?: "exact" | "inferred";
}

export function estimateComponentSize(node: ArchitectureComponentNode): { width: number; height: number } {
  const titleLen = node.label.length;
  const fileLen = node.files[0]?.path ? (node.files[0].path.split("/").pop()?.length ?? 0) : 0;
  const width = Math.min(268, Math.max(196, Math.max(titleLen * 8 + 58, fileLen * 7 + 48)));
  const height = node.files[0] ? 78 : 64;
  return { width, height };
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

  const elkChildren: ElkNode[] = activeGroups.map((group) => {
    const children = nodesByGroup.get(group.id) ?? [];
    const isCollapsed = collapsedGroupIds.has(group.id);
    const groupId = `grp__${group.id}`;

    if (isCollapsed) {
      for (const child of children) nodeToEffectiveTarget.set(child.id, groupId);
      return {
        id: groupId,
        width: 240,
        height: 82,
      };
    }

    for (const child of children) nodeToEffectiveTarget.set(child.id, child.id);

    return {
      id: groupId,
      layoutOptions: {
        "elk.algorithm": "layered",
        "elk.direction": direction,
        "elk.padding": "[top=48,left=18,bottom=18,right=18]",
        "elk.spacing.nodeNode": "22",
        "elk.layered.spacing.nodeNodeBetweenLayers": "36",
      },
      children: children.map((comp) => {
        const size = estimateComponentSize(comp);
        return {
          id: comp.id,
          width: size.width,
          height: size.height,
        };
      }),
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

  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": direction,
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.spacing.nodeNode": "34",
      "elk.layered.spacing.nodeNodeBetweenLayers": "58",
      "elk.layered.cycleBreaking.strategy": "GREEDY",
      "elk.edgeRouting": "ORTHOGONAL",
    },
    children: elkChildren,
    edges: validEdges.map((e) => ({
      id: e.id,
      sources: [e.source],
      targets: [e.target],
    })),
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
        width: elkGroup.width ?? 260,
        height: elkGroup.height ?? 140,
      },
      data: {
        group,
        collapsed: isCollapsed,
        childCount: groupChildren.length,
      },
      draggable: true,
      selectable: false,
    });

    if (!isCollapsed) {
      for (const elkChild of elkGroup.children ?? []) {
        const comp = groupChildren.find((c) => c.id === elkChild.id);
        if (!comp) continue;
        flowNodes.push({
          id: comp.id,
          type: "componentNode",
          parentId: elkGroup.id,
          extent: "parent",
          position: { x: elkChild.x ?? 18, y: elkChild.y ?? 48 },
          style: {
            width: elkChild.width ?? 210,
            height: elkChild.height ?? 72,
          },
          data: {
            component: comp,
          },
          draggable: true,
        });
      }
    }
  }

  const flowEdges: Edge[] = validEdges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    label: e.original.label,
    type: "smoothstep",
    data: {
      evidence: e.original.evidence,
      edgeType: e.original.type,
    },
    style: {
      strokeDasharray:
        e.original.evidence === "verified" || e.original.evidence === "documented"
          ? undefined
          : "5 4",
      strokeWidth: e.original.evidence === "verified" ? 1.8 : 1.4,
    },
  }));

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
    // Undirected + directed BFS shortest path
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
