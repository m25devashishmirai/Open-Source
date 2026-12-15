"use client";

import { useEffect, useRef, useState } from "react";

const PARTICLE_COUNT = 1200;
const ROTATION_SPEED = 0.7;
const MORPH_DURATION_MS = 1050;
const GEOMETRY_NAMES = [
  "Flowing Wave",
  "Sphere",
  "Torus",
  "DNA Double Helix",
  "Spiral Galaxy",
  "Möbius Strip",
] as const;

interface Point3D {
  x: number;
  y: number;
  z: number;
}

function sampleGeometry(kind: number, index: number, total: number, timeAngle: number): Point3D {
  const u = (index % 48) / 47;
  const v = Math.floor(index / 48) / Math.max(1, Math.floor(total / 48));
  const t = index / total;

  switch (kind % 6) {
    case 0: {
      // Flowing Wave — enhanced vertical amplitude and 3D cross-wave depth
      const x = u * 2 - 1;
      const z = v * 2 - 1;
      const y =
        Math.sin(x * 4.2 + z * 2.1 + timeAngle) * 0.44 +
        Math.cos(z * 3.1 - timeAngle * 0.65) * 0.14;
      return { x, y, z };
    }
    case 1: {
      // Fibonacci Sphere
      const phi = Math.acos(1 - 2 * ((index + 0.5) / total));
      const theta = Math.PI * (1 + Math.sqrt(5)) * index;
      const r = 0.92;
      return {
        x: r * Math.sin(phi) * Math.cos(theta),
        y: r * Math.cos(phi),
        z: r * Math.sin(phi) * Math.sin(theta),
      };
    }
    case 2: {
      // Torus
      const major = 0.72;
      const minor = 0.3;
      const theta = u * Math.PI * 2;
      const phi = v * Math.PI * 2;
      return {
        x: (major + minor * Math.cos(phi)) * Math.cos(theta),
        y: minor * Math.sin(phi),
        z: (major + minor * Math.cos(phi)) * Math.sin(theta),
      };
    }
    case 3: {
      // DNA Double Helix
      const strand = index % 2 === 0 ? 0 : Math.PI;
      const turns = t * Math.PI * 6;
      const r = index % 9 === 0 ? (t * 2 - 1) * 0.45 : 0.48;
      const angle = turns + strand;
      return {
        x: r * Math.cos(angle),
        y: (t * 2 - 1) * 0.95,
        z: r * Math.sin(angle),
      };
    }
    case 4: {
      // Spiral Galaxy
      const arms = 3;
      const arm = index % arms;
      const radius = Math.pow(t, 0.72) * 1.05;
      const spin = radius * 4.2 + (arm * Math.PI * 2) / arms;
      const scatter = ((index * 37) % 100) / 100 - 0.5;
      return {
        x: Math.cos(spin) * radius + scatter * 0.12,
        y: (Math.sin(radius * 3) * 0.08 + scatter * 0.14) * (1.1 - radius * 0.5),
        z: Math.sin(spin) * radius + scatter * 0.12,
      };
    }
    default: {
      // Möbius Strip
      const s = u * Math.PI * 2;
      const w = (v - 0.5) * 0.52;
      const r = 0.78 + w * Math.cos(s / 2);
      return {
        x: r * Math.cos(s),
        y: w * Math.sin(s / 2) * 1.4,
        z: r * Math.sin(s),
      };
    }
  }
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

const seedOffsets = Array.from({ length: PARTICLE_COUNT }, (_, i) => ({
  dx: Math.sin(i * 12.9898) * 0.28,
  dy: Math.cos(i * 78.233) * 0.28,
  dz: Math.sin(i * 39.425) * 0.28,
}));

export function ParticleWave() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [geometryIndex, setGeometryIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const stateRef = useRef({
    fromKind: 0,
    toKind: 0,
    morphStart: 0,
    morphProgress: 1,
    angle: 0.4,
    pointerX: 0,
    pointerY: 0,
    hovering: false,
    paused: false,
  });

  useEffect(() => {
    stateRef.current.paused = paused;
  }, [paused]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      if (event.key.toLowerCase() === "p" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        setPaused((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const advanceGeometry = () => {
    setGeometryIndex((prev) => {
      const next = (prev + 1) % GEOMETRY_NAMES.length;
      const s = stateRef.current;
      s.fromKind = s.morphProgress >= 0.5 ? s.toKind : s.fromKind;
      s.toKind = next;
      s.morphStart = performance.now();
      s.morphProgress = 0;
      return next;
    });
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0;
    let height = 0;
    let visible = false;
    let frame = 0;
    let previous = 0;
    let slowFrames = 0;
    let stride = 1;
    let activeCount = PARTICLE_COUNT;

    // Pre-allocated typed buffers to avoid per-frame object allocations
    const bufX = new Float32Array(PARTICLE_COUNT);
    const bufY = new Float32Array(PARTICLE_COUNT);
    const bufZ = new Float32Array(PARTICLE_COUNT);
    const bufBand = new Uint8Array(PARTICLE_COUNT);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      bufBand[i] = i % 14 === 0 ? 2 : i % 5 < 2 ? 0 : 1;
    }

    const render = (now: number) => {
      context.clearRect(0, 0, width, height);
      const s = stateRef.current;

      if (s.morphProgress < 1) {
        const raw = reduced.matches ? 1 : Math.min(1, (now - s.morphStart) / MORPH_DURATION_MS);
        s.morphProgress = raw;
      }

      const morphing = s.morphProgress < 1;
      const t = easeInOutCubic(s.morphProgress);
      const dispersion = morphing ? Math.sin(s.morphProgress * Math.PI) * (reduced.matches ? 0 : 1) : 0;
      const angle = s.angle + s.pointerX * 0.55;
      const tilt = s.pointerY * 0.25;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);
      const sinT = Math.sin(tilt);
      const cosT = Math.cos(tilt);
      const scale = Math.min(width * 0.36, height * 0.44);
      const attract = s.hovering ? 1.03 : 1;
      const cx = width / 2;
      const cy = height / 2;

      for (let i = 0; i < activeCount; i += stride) {
        if (morphing) {
          const a = sampleGeometry(s.fromKind, i, activeCount, s.angle);
          const b = sampleGeometry(s.toKind, i, activeCount, s.angle);
          const seed = seedOffsets[i];
          bufX[i] = a.x + (b.x - a.x) * t + seed.dx * dispersion;
          bufY[i] = a.y + (b.y - a.y) * t + seed.dy * dispersion;
          bufZ[i] = a.z + (b.z - a.z) * t + seed.dz * dispersion;
        } else {
          const b = sampleGeometry(s.toKind, i, activeCount, s.angle);
          bufX[i] = b.x;
          bufY[i] = b.y;
          bufZ[i] = b.z;
        }
      }

      for (let color = 0; color < 3; color++) {
        context.fillStyle = ["#7057F5", "#927DFF", "#C3F73A"][color];
        context.beginPath();
        for (let i = 0; i < activeCount; i += stride) {
          if (bufBand[i] !== color) continue;

          const px = bufX[i];
          const py = bufY[i];
          const pz = bufZ[i];

          const rx = px * cosA - pz * sinA;
          const rz1 = px * sinA + pz * cosA;
          const ry = py * cosT - rz1 * sinT;
          const rz = py * sinT + rz1 * cosT;

          const perspective = 1 / (1 + rz * 0.24);
          const left = cx + rx * scale * perspective * attract;
          const top = cy + (ry + rz * 0.18) * scale * perspective * attract;
          const size = (color === 2 ? 2.25 : 1.55) * perspective;

          context.moveTo(left + size, top);
          context.arc(left, top, size, 0, Math.PI * 2);
        }
        context.fill();
      }
    };

    const animate = (time: number) => {
      frame = 0;
      const s = stateRef.current;
      if (previous) {
        const elapsed = time - previous;
        if (elapsed > 25 && elapsed < 100 && ++slowFrames >= 20) stride = 2;
        if (!s.paused) {
          s.angle = (s.angle + (Math.min(elapsed, 40) / 1000) * ROTATION_SPEED) % (2 * Math.PI);
        }
        if (!s.hovering) {
          s.pointerX *= 0.94;
          s.pointerY *= 0.94;
        }
      }
      previous = time;
      render(time);
      frame = requestAnimationFrame(animate);
    };

    const update = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      previous = 0;
      if (reduced.matches) {
        stateRef.current.pointerX = 0;
        stateRef.current.pointerY = 0;
      }
      render(performance.now());
      if (visible && !document.hidden && !reduced.matches) {
        frame = requestAnimationFrame(animate);
      }
    };

    const resize = new ResizeObserver(([entry]) => {
      ({ width, height } = entry.contentRect);
      const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 8 : 8;
      activeCount = width < 520 || cores <= 4 ? 540 : width < 960 ? 840 : PARTICLE_COUNT;
      const ratio = Math.min(devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      render(performance.now());
    });
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || !width || !height) return;
      const rect = canvas.getBoundingClientRect();
      stateRef.current.hovering = true;
      stateRef.current.pointerX = ((event.clientX - rect.left) / width - 0.5) * 1.1;
      stateRef.current.pointerY = ((event.clientY - rect.top) / height - 0.5) * 0.9;
    };
    const leave = () => {
      stateRef.current.hovering = false;
    };

    resize.observe(canvas);
    intersection.observe(canvas);
    reduced.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerleave", leave);

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      intersection.disconnect();
      reduced.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", leave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      role="button"
      tabIndex={0}
      aria-label={`Interactive particle sculpture (${GEOMETRY_NAMES[geometryIndex]}). Click or press Enter to morph to the next geometry.`}
      onClick={advanceGeometry}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          advanceGeometry();
        }
      }}
      className="particle-canvas-interactive"
    />
  );
}
