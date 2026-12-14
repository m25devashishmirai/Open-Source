"use client";

import { useEffect, useRef } from "react";

export type AssistantWaveState = "idle" | "hover" | "thinking" | "responding" | "error";

interface AssistantWaveProps {
  state?: AssistantWaveState;
  compact?: boolean;
  active?: boolean;
}

export function AssistantWave({
  state = "idle",
  compact = false,
  active = true,
}: AssistantWaveProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<AssistantWaveState>(state);
  const pointerRef = useRef({ x: 0, y: 0, inside: false });

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const count = compact ? 96 : 420;
    const cols = compact ? 24 : 42;
    const rows = Math.max(1, Math.floor(count / cols));

    let width = 0;
    let height = 0;
    let frame = 0;
    let phase = 0;
    let previous = 0;

    const render = () => {
      if (!width || !height) return;
      ctx.clearRect(0, 0, width, height);

      const s = stateRef.current;
      const speedMult = s === "thinking" ? 1.85 : s === "responding" ? 1.4 : s === "error" ? 0.35 : 1;
      const ampMult = s === "thinking" ? 1.25 : s === "error" ? 0.55 : 1;

      for (let colorIdx = 0; colorIdx < 3; colorIdx++) {
        ctx.fillStyle = ["#7057F5", "#B39AFF", "#C3F73A"][colorIdx];
        ctx.beginPath();

        for (let i = 0; i < count; i++) {
          const isLime = s === "thinking" ? i % 9 === 0 : i % 19 === 0;
          const band = isLime ? 2 : i % 3 === 0 ? 0 : 1;
          if (band !== colorIdx) continue;

          const col = i % cols;
          const row = Math.floor(i / cols);
          const u = col / Math.max(cols - 1, 1);
          const v = row / Math.max(rows - 1, 1) - 0.5;

          const wave1 = Math.sin(u * Math.PI * 2.6 + phase * speedMult + v * 2.2);
          const wave2 = Math.cos(u * Math.PI * 1.4 - phase * 0.7 * speedMult);
          const yOffset = (wave1 * 0.65 + wave2 * 0.35) * (height * 0.24) * ampMult;

          const depth = Math.sin(u * Math.PI * 2 + phase * 0.5 + v * 3);
          const pBoost = pointerRef.current.inside
            ? Math.exp(-Math.pow((u - pointerRef.current.x) * 3.5, 2)) * 8
            : 0;

          const x = u * (width - 20) + 10;
          const y = height * 0.5 + v * (height * 0.28) + yOffset - pBoost;
          const r = (isLime ? 2.0 : 1.35) * (0.78 + (depth + 1) * 0.22) * (compact ? 0.85 : 1);

          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, Math.PI * 2);
        }
        ctx.fill();
      }
    };

    const animate = (time: number) => {
      frame = 0;
      if (previous) {
        const dt = Math.min(time - previous, 40) / 1000;
        phase = (phase + dt * 1.35) % (Math.PI * 200);
      }
      previous = time;
      render();
      if (!document.hidden && !reduced.matches) {
        frame = requestAnimationFrame(animate);
      }
    };

    const startOrStatic = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      previous = 0;
      render();
      if (!document.hidden && !reduced.matches) {
        frame = requestAnimationFrame(animate);
      }
    };

    const resize = new ResizeObserver(([entry]) => {
      ({ width, height } = entry.contentRect);
      const ratio = Math.min(devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      render();
    });

    const onMove = (event: PointerEvent) => {
      if (compact || !width) return;
      const rect = canvas.getBoundingClientRect();
      pointerRef.current = {
        x: (event.clientX - rect.left) / width,
        y: (event.clientY - rect.top) / Math.max(height, 1),
        inside: true,
      };
    };
    const onLeave = () => {
      pointerRef.current.inside = false;
    };

    resize.observe(canvas);
    reduced.addEventListener("change", startOrStatic);
    document.addEventListener("visibilitychange", startOrStatic);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    startOrStatic();

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      reduced.removeEventListener("change", startOrStatic);
      document.removeEventListener("visibilitychange", startOrStatic);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
    };
  }, [active, compact]);

  return (
    <div className={compact ? "assistant-wave-compact" : "assistant-wave-stage"} aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
}
