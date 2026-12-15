import { Minus, Plus, RotateCcw } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { ArchitectureLayerId, RepositoryArchitecture } from "@/types";

const initialYaw = -22;

export function SpatialArchitecture({ architecture, onSelect }: {
  architecture: RepositoryArchitecture;
  onSelect: (id: ArchitectureLayerId) => void;
}) {
  const [yaw, setYaw] = useState(initialYaw);
  const [zoom, setZoom] = useState(1);
  const [filter, setFilter] = useState("all");
  const [activePath, setActivePath] = useState("/");
  const drag = useRef<{ x: number; yaw: number; moved: boolean } | null>(null);
  const radians = yaw * Math.PI / 180;

  const branches = useMemo(() => {
    const entries = architecture.nodes.flatMap((layer) =>
      layer.directories.map((directory) => ({
        ...directory,
        layer: layer.id,
      })),
    );
    const roots = architecture.topDirectories.map((directory) => ({
      ...directory,
      layer: entries.find((entry) => entry.name.split("/")[0] === directory.name)?.layer,
    }));
    const directories = [
      ...new Map([...roots, ...entries].map((directory) => [directory.name, directory])).values(),
    ];
    return directories
      .filter((directory) => filter === "all" || directory.layer === filter)
      .sort((a, b) => a.name.split("/").length - b.name.split("/").length)
      .slice(0, 12);
  }, [architecture.nodes, architecture.topDirectories, filter]);

  const points = useMemo(
    () => [
      { path: "/", x: 320, y: 215, scale: 1.15, parent: "", layer: undefined, count: architecture.totalFiles },
      ...branches.map((directory, index) => {
        const angle = index * Math.PI * (3 - Math.sqrt(5)) - 0.9;
        const radius = 104 + (index % 3) * 45;
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;
        const depth = x * Math.sin(radians) + z * Math.cos(radians);
        const scale = 520 / (520 - depth);
        const parent = branches.find(
          (branch) => branch.name === directory.name.split("/").slice(0, -1).join("/"),
        );
        return {
          path: directory.name,
          parent: parent?.name ?? "/",
          layer: directory.layer,
          count: directory.count,
          x: 320 + (x * Math.cos(radians) - z * Math.sin(radians)) * scale * zoom,
          y: 215 + ((index % 2 ? 40 : -38) + depth * 0.59) * scale * zoom,
          scale,
        };
      }),
    ],
    [architecture.totalFiles, branches, radians, zoom],
  );
  const active = points.find((point) => point.path === activePath) ?? points[0];
  const choose = (point: typeof active) => {
    setActivePath(point.path);
    if (point.layer) onSelect(point.layer);
  };
  const orbit = (angle: number) => ((angle + 540) % 360 + 360) % 360 - 180;
  const changeZoom = (delta: number) => setZoom((value) => Math.min(1.4, Math.max(0.65, value + delta)));

  return (
    <div className="spatial-map">
      <div className="spatial-heading">
        <h3>Spatial repository map</h3>
        <select aria-label="Filter architecture layers" value={filter} onChange={(event) => {
          setFilter(event.target.value);
          setActivePath("/");
        }}>
          <option value="all">All</option>
          {architecture.nodes.map((node) => <option key={node.id} value={node.id}>{node.label}</option>)}
        </select>
      </div>
      <svg viewBox="0 0 640 420" className="arch-svg" role="group" aria-label="3D repository directory graph"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          const node = (event.target as Element).closest(".spatial-node");
          const isRoot = node?.getAttribute("aria-label") === "Repository root";
          if (node && !isRoot) return;
          drag.current = { x: event.clientX, yaw, moved: false };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          const deltaX = event.clientX - drag.current.x;
          if (Math.abs(deltaX) > 4) drag.current.moved = true;
          setYaw(orbit(drag.current.yaw + deltaX * 0.65));
        }}
        onPointerUp={() => {
          if (drag.current && !drag.current.moved) {
            setActivePath("/");
          }
          drag.current = null;
        }}
        onLostPointerCapture={() => { drag.current = null; }}>
        <g className="spatial-orbits" transform={`translate(320 215) rotate(${-21 + yaw * 0.25}) scale(${zoom})`} aria-hidden="true">
          {[55, 112, 175].map((r) => <ellipse key={r} rx={r} ry={r * 0.51} />)}
        </g>
        {points.slice(1).map((point) => {
          const from = points.find((entry) => entry.path === point.parent) ?? points[0];
          return <line className="spatial-edge" key={point.path} x1={from.x} y1={from.y} x2={point.x} y2={point.y}
            data-active={point.path === active.path || from.path === active.path} />;
        })}
        {points.map((point) => (
          <g key={point.path} className="spatial-node" role="button" tabIndex={0}
            aria-label={point.path === "/" ? "Repository root" : point.path} aria-pressed={point.path === active.path}
            data-nested={point.parent !== "/" && point.path !== "/"}
            transform={`translate(${point.x} ${point.y}) scale(${point.scale})`}
            onClick={() => choose(point)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                choose(point);
              }
            }}>
            <circle className="spatial-node-halo" r={point.path === "/" ? 18 : 13} />
            <circle r={point.path === "/" ? 12 : 7} />
            <text x={point.path === "/" ? 23 : 12} y={-9}>{point.path === "/" ? "root" : point.path.split("/").at(-1)}</text>
          </g>
        ))}
      </svg>
      <div className="spatial-controls">
        <span>Drag to rotate · Select nodes</span>
        <div>
          <button type="button" aria-label="Zoom out" onClick={() => changeZoom(-0.15)}><Minus size={15} /></button>
          <button type="button" aria-label="Zoom in" onClick={() => changeZoom(0.15)}><Plus size={15} /></button>
          <button type="button" aria-label="Reset view" onClick={() => { setYaw(initialYaw); setZoom(1); }}><RotateCcw size={15} /></button>
        </div>
      </div>
      <p className="spatial-selection" aria-live="polite">{active.path} — {active.path === "/" ? "Repository root" : `${active.count} files`}</p>
      <div className="spatial-chips">
        {points.map((point) => (
          <button key={point.path} type="button" aria-pressed={point.path === active.path}
            onClick={() => choose(point)}>{point.path === "/" ? "root" : point.path}</button>
        ))}
      </div>
    </div>
  );
}
