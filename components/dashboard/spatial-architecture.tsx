import { useState } from "react";
import type { ArchitectureLayerId, RepositoryArchitecture } from "@/types";

const positions: Record<ArchitectureLayerId, [number, number, number]> = {
  ui: [-155, -40, 45],
  api: [-45, 25, -35],
  core: [65, -42, 10],
  data: [165, 28, -35],
  tests: [-93, 94, 25],
  infra: [80, 91, 50],
};

export function SpatialArchitecture({
  architecture,
  selected,
  onSelect,
}: {
  architecture: RepositoryArchitecture;
  selected: ArchitectureLayerId | undefined;
  onSelect: (id: ArchitectureLayerId) => void;
}) {
  const [yaw, setYaw] = useState(-22);
  const radians = yaw * Math.PI / 180;
  const nodes = architecture.nodes.map((node) => {
    const [x, y, z] = positions[node.id];
    const depth = x * Math.sin(radians) + z * Math.cos(radians);
    const scale = 460 / (460 - depth);
    return {
      ...node,
      depth,
      scale,
      x: 260 + (x * Math.cos(radians) - z * Math.sin(radians)) * scale,
      y: 105 + (y + depth * 0.22) * scale,
    };
  }).sort((a, b) => a.depth - b.depth);

  return (
    <div className="spatial-map">
      <div className="spatial-controls">
        <label htmlFor="architecture-orbit">Orbit angle</label>
        <input id="architecture-orbit" type="range" min="-180" max="180" value={yaw}
          onChange={(event) => setYaw(Number(event.target.value))} />
        <button className="copy-report-button" type="button" onClick={() => setYaw(-22)}>Reset view</button>
      </div>
      <svg viewBox="0 0 520 250" className="arch-svg" role="group" aria-label="3D repository layer graph">
        {architecture.edges.map((edge) => {
          const from = nodes.find((node) => node.id === edge.from);
          const to = nodes.find((node) => node.id === edge.to);
          if (!from || !to) return null;
          const active = from.id === selected || to.id === selected;
          return (
            <line key={edge.from + edge.to} x1={from.x} y1={from.y} x2={to.x} y2={to.y}
              stroke={active ? "var(--signature-accent)" : "var(--purple)"} opacity={active ? 1 : 0.42}>
              <title>{from.label} → {to.label} · {edge.label}</title>
            </line>
          );
        })}
        {nodes.map((node) => (
          <g key={node.id} className="spatial-node" role="button" tabIndex={0}
            aria-label={`${node.label}, ${node.fileCount} files`} aria-pressed={selected === node.id}
            transform={`translate(${node.x} ${node.y}) scale(${node.scale})`}
            onClick={() => onSelect(node.id)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect(node.id);
              }
            }}>
            <rect x="-51" y="-17" width="102" height="34" rx="8" />
            <text textAnchor="middle" dominantBaseline="central">{node.label}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}
