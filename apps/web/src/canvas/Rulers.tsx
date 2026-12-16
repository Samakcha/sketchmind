import { forwardRef, useImperativeHandle, useRef } from 'react';

/** Width of the ruler strip on each edge, in CSS px. */
export const RULER = 26;

export interface Viewport {
  scrollX: number;
  scrollY: number;
  zoom: number;
}

export interface RulersHandle {
  draw: (v: Viewport) => void;
}

/** Smallest "nice" step (1, 2, 5 × 10^k) whose on-screen size is at least `minPx`. */
export function niceStep(minPx: number, zoom: number): number {
  const raw = minPx / zoom;
  const pow = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) if (m * pow >= raw) return m * pow;
  return 10 * pow;
}

const fmt = (n: number) => {
  const v = Math.round(n * 100) / 100;
  return Math.abs(v) >= 10000 ? `${Math.round(v / 1000)}k` : String(v);
};

/**
 * Measurement strips on all four edges, like a cutting mat. The numbers are
 * canvas units and follow scrolling and zooming; the strips stay pinned.
 */
export const Rulers = forwardRef<RulersHandle, { ink: string; background: string }>(function Rulers(
  { ink, background },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const last = useRef<Viewport>({ scrollX: 0, scrollY: 0, zoom: 1 });

  useImperativeHandle(
    ref,
    () => ({
      draw(v) {
        last.current = v;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const dpr = window.devicePixelRatio || 1;
        const W = canvas.clientWidth;
        const H = canvas.clientHeight;
        if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
          canvas.width = Math.round(W * dpr);
          canvas.height = Math.round(H * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);

        // Strips.
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, W, RULER);
        ctx.fillRect(0, H - RULER, W, RULER);
        ctx.fillRect(0, 0, RULER, H);
        ctx.fillRect(W - RULER, 0, RULER, H);

        ctx.strokeStyle = ink;
        ctx.fillStyle = ink;
        ctx.lineWidth = 1;
        ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';

        // Inner border.
        ctx.globalAlpha = 0.55;
        ctx.strokeRect(RULER + 0.5, RULER + 0.5, W - 2 * RULER - 1, H - 2 * RULER - 1);

        const minor = niceStep(7, v.zoom);
        const label = niceStep(70, v.zoom);
        const mid = label / 2;
        const toScreenX = (x: number) => (x + v.scrollX) * v.zoom + RULER;
        const toScreenY = (y: number) => (y + v.scrollY) * v.zoom + RULER;
        const isMultiple = (n: number, step: number) =>
          Math.abs(n / step - Math.round(n / step)) < 1e-6;

        // Horizontal rulers (top + bottom).
        const x0 = Math.floor(-v.scrollX / minor) * minor;
        const x1 = (W - 2 * RULER) / v.zoom - v.scrollX;
        ctx.textAlign = 'center';
        for (let x = x0; x <= x1 + minor; x += minor) {
          const sx = Math.round(toScreenX(x)) + 0.5;
          if (sx < RULER || sx > W - RULER) continue;
          const big = isMultiple(x, label);
          const len = big ? 11 : isMultiple(x, mid) ? 7 : 4;
          ctx.globalAlpha = big ? 0.9 : 0.55;
          ctx.beginPath();
          ctx.moveTo(sx, RULER);
          ctx.lineTo(sx, RULER - len);
          ctx.moveTo(sx, H - RULER);
          ctx.lineTo(sx, H - RULER + len);
          ctx.stroke();
          if (big) {
            ctx.globalAlpha = 0.85;
            ctx.fillText(fmt(x), sx, 10);
            ctx.fillText(fmt(x), sx, H - 3);
          }
        }

        // Vertical rulers (left + right), labels rotated.
        const y0 = Math.floor(-v.scrollY / minor) * minor;
        const y1 = (H - 2 * RULER) / v.zoom - v.scrollY;
        for (let y = y0; y <= y1 + minor; y += minor) {
          const sy = Math.round(toScreenY(y)) + 0.5;
          if (sy < RULER || sy > H - RULER) continue;
          const big = isMultiple(y, label);
          const len = big ? 11 : isMultiple(y, mid) ? 7 : 4;
          ctx.globalAlpha = big ? 0.9 : 0.55;
          ctx.beginPath();
          ctx.moveTo(RULER, sy);
          ctx.lineTo(RULER - len, sy);
          ctx.moveTo(W - RULER, sy);
          ctx.lineTo(W - RULER + len, sy);
          ctx.stroke();
          if (big) {
            ctx.globalAlpha = 0.85;
            for (const [cx, rot] of [
              [9, -Math.PI / 2],
              [W - 9, Math.PI / 2],
            ] as const) {
              ctx.save();
              ctx.translate(cx, sy);
              ctx.rotate(rot);
              ctx.fillText(fmt(y), 0, 3);
              ctx.restore();
            }
          }
        }
        ctx.globalAlpha = 1;
      },
    }),
    [ink, background],
  );

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-hidden
    />
  );
});
