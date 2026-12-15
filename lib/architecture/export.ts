import type { Edge, Node } from "@xyflow/react";
import type { SystemDiagramData } from "@/types/architecture";
import { sanitizeMermaidText } from "./schema";

export function buildArchitectureSvgString(params: {
  system: SystemDiagramData;
  nodes: Node[];
  edges: Edge[];
  theme: "dark" | "light";
}): string {
  const { system, nodes, edges, theme } = params;
  const isDark = theme === "dark";
  const bg = isDark ? "#0D0E14" : "#F8F9FC";
  const groupFill = isDark ? "#151722" : "#FFFFFF";
  const groupBorder = isDark ? "#2A2D3D" : "#E2E4EE";
  const nodeFill = isDark ? "#1B1E2B" : "#F4F5FA";
  const nodeBorder = isDark ? "#34384E" : "#D4D7E6";
  const textPrimary = isDark ? "#F3F4F8" : "#161822";
  const textMuted = isDark ? "#9CA0B3" : "#606478";
  const accent = isDark ? "#927DFF" : "#7057F5";

  const nodePositions = new Map<string, { x: number; y: number; w: number; h: number }>();
  const parentOffsets = new Map<string, { x: number; y: number }>();

  for (const n of nodes) {
    if (!n.parentId) {
      parentOffsets.set(n.id, n.position);
    }
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of nodes) {
    const parentPos = n.parentId ? parentOffsets.get(n.parentId) ?? { x: 0, y: 0 } : { x: 0, y: 0 };
    const x = n.position.x + parentPos.x;
    const y = n.position.y + parentPos.y;
    const w = Number(n.style?.width ?? n.measured?.width ?? 220);
    const h = Number(n.style?.height ?? n.measured?.height ?? 76);
    nodePositions.set(n.id, { x, y, w, h });
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 640;
    maxY = 360;
  }

  const pad = 36;
  const vbX = Math.floor(minX - pad);
  const vbY = Math.floor(minY - pad);
  const vbW = Math.max(400, Math.ceil(maxX - minX + pad * 2));
  const vbH = Math.max(240, Math.ceil(maxY - minY + pad * 2));

  const esc = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" width="${vbW}" height="${vbH}">`,
    `<defs><marker id="pulse-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${accent}"/></marker></defs>`,
    `<rect x="${vbX}" y="${vbY}" width="${vbW}" height="${vbH}" fill="${bg}" />`,
    `<text x="${vbX + 16}" y="${vbY + 22}" fill="${textMuted}" font-family="Inter, sans-serif" font-size="11">${esc(system.repository)} · ${esc(system.commitSha.slice(0, 7))} · Pulse Architecture</text>`,
  ];

  // Groups first
  for (const n of nodes) {
    if (n.type !== "subsystemGroup") continue;
    const pos = nodePositions.get(n.id);
    if (!pos) continue;
    const label = sanitizeMermaidText(String((n.data as { group?: { label?: string } })?.group?.label ?? n.id));
    parts.push(
      `<rect x="${pos.x}" y="${pos.y}" width="${pos.w}" height="${pos.h}" rx="14" fill="${groupFill}" stroke="${groupBorder}" stroke-width="1.2" />`,
      `<text x="${pos.x + 14}" y="${pos.y + 24}" fill="${textPrimary}" font-family="Space Grotesk, sans-serif" font-size="13" font-weight="600">${esc(label)}</text>`,
    );
  }

  // Edges
  for (const e of edges) {
    const src = nodePositions.get(e.source);
    const tgt = nodePositions.get(e.target);
    if (!src || !tgt) continue;
    const x1 = src.x + src.w / 2;
    const y1 = src.y + src.h / 2;
    const x2 = tgt.x + tgt.w / 2;
    const y2 = tgt.y + tgt.h / 2;
    const dashed = e.style?.strokeDasharray ? ` stroke-dasharray="5 4"` : "";
    parts.push(
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${accent}" stroke-opacity="0.72" stroke-width="1.5"${dashed} marker-end="url(#pulse-arrow)" />`,
    );
    if (e.label) {
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 - 4;
      parts.push(
        `<text x="${mx}" y="${my}" text-anchor="middle" fill="${textMuted}" font-family="Inter, sans-serif" font-size="10">${esc(String(e.label))}</text>`,
      );
    }
  }

  // Component nodes
  for (const n of nodes) {
    if (n.type !== "componentNode") continue;
    const pos = nodePositions.get(n.id);
    if (!pos) continue;
    const comp = (n.data as { component?: { label?: string; files?: { path: string }[] } })?.component;
    const title = sanitizeMermaidText(comp?.label ?? n.id);
    const file = comp?.files?.[0]?.path ? comp.files[0].path.split("/").pop() ?? "" : "";
    parts.push(
      `<rect x="${pos.x}" y="${pos.y}" width="${pos.w}" height="${pos.h}" rx="10" fill="${nodeFill}" stroke="${nodeBorder}" stroke-width="1.2" />`,
      `<text x="${pos.x + 12}" y="${pos.y + 26}" fill="${textPrimary}" font-family="Inter, sans-serif" font-size="12" font-weight="600">${esc(title.slice(0, 28))}</text>`,
    );
    if (file) {
      parts.push(
        `<text x="${pos.x + 12}" y="${pos.y + 46}" fill="${textMuted}" font-family="monospace" font-size="10">${esc(file.slice(0, 30))}</text>`,
      );
    }
  }

  parts.push("</svg>");
  return parts.join("\n");
}

export function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadSvgAsPng(filename: string, svgString: string): Promise<void> {
  const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Could not rasterize SVG."));
      img.src = url;
    });
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(400, img.width) * scale;
    canvas.height = Math.max(240, img.height) * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0);
    await new Promise<void>((resolve) => {
      canvas.toBlob((blob) => {
        if (blob) {
          const pngUrl = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = pngUrl;
          a.download = filename;
          a.click();
          setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
        }
        resolve();
      }, "image/png");
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
