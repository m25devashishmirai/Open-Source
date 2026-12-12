import { useEffect, useRef } from "react";

export function SignatureCursor() {
  const ring = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ring.current;
    if (!element) return;
    const enabled = matchMedia("(pointer: fine) and (hover: hover) and (prefers-reduced-motion: no-preference)");
    let frame = 0;
    let point = { x: 0, y: 0 };
    let target = point;
    let visible = false;

    const draw = () => {
      frame = 0;
      const x = target.x - point.x;
      const y = target.y - point.y;
      point = { x: point.x + x * 0.22, y: point.y + y * 0.22 };
      element.style.transform = `translate3d(${point.x}px, ${point.y}px, 0)`;
      if (Math.abs(x) + Math.abs(y) > 0.3) frame = requestAnimationFrame(draw);
    };
    const hide = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      visible = false;
      delete element.dataset.visible;
    };
    const move = (event: PointerEvent) => {
      if (!enabled.matches || event.pointerType !== "mouse") return;
      const hit = event.target instanceof Element ? event.target : null;
      if (hit?.closest("input, textarea, select, [contenteditable]")) {
        hide();
        return;
      }
      target = { x: event.clientX, y: event.clientY };
      if (!visible) point = target;
      visible = true;
      element.dataset.visible = "";
      element.toggleAttribute("data-active", Boolean(hit?.closest("button, a, [role=button]")));
      if (!frame) frame = requestAnimationFrame(draw);
    };
    window.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", hide);
    window.addEventListener("blur", hide);
    enabled.addEventListener("change", hide);
    return () => {
      hide();
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", hide);
      window.removeEventListener("blur", hide);
      enabled.removeEventListener("change", hide);
    };
  }, []);

  return <div className="signature-cursor" aria-hidden="true" ref={ring} />;
}
