import { useEffect, useRef } from "react";

const PARTICLE_COUNT = 1200;
const ROTATION_SPEED = 0.7;
const points = Array.from({ length: PARTICLE_COUNT }, (_, index) => ({
  x: (index % 48) / 47 * 2 - 1,
  z: Math.floor(index / 48) / 24 * 2 - 1,
}));

export function ParticleWave({ paused, morphed }: { paused: boolean; morphed: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const morphRef = useRef(0);
  const angleRef = useRef(0.5);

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
    let pointer = 0;
    let slowFrames = 0;
    let stride = 1;

    const render = () => {
      context.clearRect(0, 0, width, height);
      const angle = angleRef.current + pointer;
      const sin = Math.sin(angle);
      const cos = Math.cos(angle);
      const scale = Math.min(width * 0.29, height * 0.46);
      for (let color = 0; color < 3; color++) {
        context.fillStyle = ["#7360d9", "#ac98ff", "#ddff71"][color];
        context.beginPath();
        for (let index = stride === 1 ? 0 : color % stride; index < points.length; index += stride) {
          const band = index % 13 === 0 ? 2 : index % 5 < 2 ? 0 : 1;
          if (band !== color) continue;
          const { x, z } = points[index];
          const morph = morphRef.current;
          const radialAngle = x * Math.PI;
          const ring = 0.75 + 0.23 * Math.cos(z * Math.PI);
          const worldX = x * (1 - morph) + Math.cos(radialAngle) * ring * morph;
          const worldZ = z * (1 - morph) + Math.sin(radialAngle) * ring * morph;
          const depth = worldX * sin + worldZ * cos;
          const wave = Math.sin(x * 4.8 + z * 2 + angle) * 0.36 * (1 - morph)
            + Math.sin(z * Math.PI) * 0.46 * morph;
          const perspective = 1 / (1 + depth * 0.23);
          const left = width / 2 + (worldX * cos - worldZ * sin) * scale * perspective;
          const top = height * 0.48 + (wave + depth * 0.38) * scale * perspective;
          const size = (color === 2 ? 2.2 : 1.5) * perspective;
          context.moveTo(left + size, top);
          context.arc(left, top, size, 0, Math.PI * 2);
        }
        context.fill();
      }
    };

    const animate = (time: number) => {
      frame = 0;
      if (previous) {
        const elapsed = time - previous;
        if (elapsed > 25 && elapsed < 100 && ++slowFrames >= 20) stride = 2;
        angleRef.current = (angleRef.current + Math.min(elapsed, 40) / 1000 * ROTATION_SPEED) % (2 * Math.PI);
      }
      morphRef.current += ((morphed ? 1 : 0) - morphRef.current) * 0.075;
      previous = time;
      render();
      frame = requestAnimationFrame(animate);
    };

    const update = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      previous = 0;
      if (reduced.matches || paused) {
        pointer = 0;
        morphRef.current = morphed ? 1 : 0;
      }
      render();
      if (visible && !document.hidden && !paused && !reduced.matches) {
        frame = requestAnimationFrame(animate);
      }
    };

    const resize = new ResizeObserver(([entry]) => {
      ({ width, height } = entry.contentRect);
      const ratio = Math.min(devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      render();
    });
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    const move = (event: PointerEvent) => {
      if (frame && event.pointerType === "mouse" && width) {
        pointer = ((event.clientX - canvas.getBoundingClientRect().left) / width - 0.5) * 0.8;
      }
    };
    const reset = () => { pointer = 0; };

    resize.observe(canvas);
    intersection.observe(canvas);
    reduced.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerleave", reset);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      intersection.disconnect();
      reduced.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", reset);
    };
  }, [paused, morphed]);

  return <canvas className="particle-wave" ref={canvasRef} aria-hidden="true" />;
}
