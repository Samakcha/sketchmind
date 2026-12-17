import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import rough from 'roughjs';
import { EASE } from '../ui/motion';

export interface TourStep {
  /** CSS selectors of what to point at; the box goes round all of them. */
  targets: string[];
  title: string;
  text: string;
  /** Runs when the step shows (e.g. nudge the page corner). */
  onShow?: () => void;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const PAD = 8; // gap between the target and the sketched box
const NOTE_W = 270;
const NOTE_H = 150; // rough height, for keeping the note on screen
const INK = '#ffffff';

function measure(targets: string[]): Rect | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const sel of targets) {
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      x0 = Math.min(x0, r.left);
      y0 = Math.min(y0, r.top);
      x1 = Math.max(x1, r.right);
      y1 = Math.max(y1, r.bottom);
    }
  }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Where the note goes, and the hand-drawn arrow from the box to it. The note
 * sits diagonally from the target, towards the middle of the screen, and the
 * arrow arcs over to it like a quick sketch on a whiteboard.
 */
function layout(box: Rect, vw: number, vh: number) {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const dx = cx < vw / 2 ? 1 : -1;
  const dy = cy < vh / 2 ? 1 : -1;

  // Arrow starts on the side of the box that faces the note.
  const start = {
    x: cx + dx * Math.min(box.w * 0.3, 60),
    y: dy > 0 ? box.y + box.h + 6 : box.y - 6,
  };
  // The note's near corner, well clear of the box.
  const nx = clamp(start.x + dx * 150, 16, vw - 16);
  const ny = clamp(start.y + dy * 110, 16, vh - 16);
  const note = {
    left: clamp(dx > 0 ? nx : nx - NOTE_W, 16, vw - NOTE_W - 16),
    top: clamp(dy > 0 ? ny : ny - NOTE_H, 16, vh - NOTE_H - 16),
  };
  // The arrow ends just short of where the note's text starts.
  const end = {
    x: dx > 0 ? note.left - 10 : note.left + NOTE_W + 10,
    y: note.top + 22,
  };
  // Bend: push the middle of the line sideways, bulging up (or right).
  const mx = (start.x + end.x) / 2;
  const my = (start.y + end.y) / 2;
  const vx = end.x - start.x;
  const vy = end.y - start.y;
  const len = Math.hypot(vx, vy) || 1;
  let px = -vy / len;
  let py = vx / len;
  if (py > 0 || (py === 0 && px < 0)) {
    px = -px;
    py = -py;
  }
  const bend = len * 0.35;
  const ctrl = { x: mx + px * bend, y: my + py * bend };
  return { note, start, end, ctrl };
}

/** Rough.js shapes as plain SVG path data, so React can render (and animate) them. */
function sketch(box: Rect, a: ReturnType<typeof layout>, seed: number) {
  const gen = rough.generator();
  const opts = { stroke: INK, strokeWidth: 2.2, roughness: 1.3, bowing: 1.2, seed };
  const rect = gen.rectangle(box.x, box.y, box.w, box.h, opts);
  const curve = gen.path(
    `M ${a.start.x} ${a.start.y} Q ${a.ctrl.x} ${a.ctrl.y} ${a.end.x} ${a.end.y}`,
    { ...opts, roughness: 0.9 },
  );
  // Arrowhead along the curve's final direction.
  const tx = a.end.x - a.ctrl.x;
  const ty = a.end.y - a.ctrl.y;
  const t = Math.hypot(tx, ty) || 1;
  const head = (turn: number) => {
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const ux = -(tx / t);
    const uy = -(ty / t);
    return gen.line(
      a.end.x,
      a.end.y,
      a.end.x + 16 * (ux * c - uy * s),
      a.end.y + 16 * (ux * s + uy * c),
      { ...opts, roughness: 0.7 },
    );
  };
  const paths = (d: ReturnType<typeof gen.line>) => gen.toPaths(d).map((p) => p.d);
  return {
    rect: paths(rect),
    arrow: [...paths(curve), ...paths(head(0.5)), ...paths(head(-0.5))],
  };
}

/**
 * The spotlight tour: everything dims except the feature being explained,
 * which gets a sketchy box, a curved hand-drawn arrow and a handwritten note.
 */
export function Tour({ steps: all, onClose }: { steps: TourStep[]; onClose: () => void }) {
  // Leave out anything not on screen right now (e.g. the footer on a phone).
  const [steps] = useState(() => all.filter((s) => measure(s.targets)));
  const [i, setI] = useState(0);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [target, setTarget] = useState<Rect | null>(null);
  const step = steps[i];

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!step) onClose();
  }, [step, onClose]);

  useLayoutEffect(() => {
    if (!step) return;
    setTarget(measure(step.targets));
    step.onShow?.();
  }, [step, size]);

  const last = i === steps.length - 1;
  const next = () => (last ? onClose() : setI((n) => n + 1));
  const back = () => setI((n) => Math.max(0, n - 1));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight' || e.key === 'Enter') next();
      else if (e.key === 'ArrowLeft') back();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const drawn = useMemo(() => {
    if (!target) return null;
    const box = {
      x: target.x - PAD,
      y: target.y - PAD,
      w: target.w + PAD * 2,
      h: target.h + PAD * 2,
    };
    const a = layout(box, size.w, size.h);
    return { box, a, paths: sketch(box, a, 7 + i * 13) };
  }, [target, size, i]);

  if (!step) return null;

  return (
    <motion.div
      className="sm-tour"
      role="dialog"
      aria-modal="true"
      aria-label={`Tour, step ${i + 1} of ${steps.length}: ${step.title}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
    >
      <svg className="sm-tour-svg" width={size.w} height={size.h}>
        <defs>
          <mask id="sm-tour-hole">
            <rect width="100%" height="100%" fill="white" />
            {drawn && (
              <motion.rect
                fill="black"
                rx={10}
                animate={{
                  x: drawn.box.x,
                  y: drawn.box.y,
                  width: drawn.box.w,
                  height: drawn.box.h,
                }}
                initial={false}
                transition={{ duration: 0.45, ease: EASE }}
              />
            )}
          </mask>
        </defs>
        <rect width="100%" height="100%" className="sm-tour-dim" mask="url(#sm-tour-hole)" />
        {drawn && (
          <g key={i} fill="none" stroke={INK} strokeLinecap="round" strokeWidth={2.2}>
            {drawn.paths.rect.map((d, k) => (
              <path key={`r${k}`} d={d} pathLength={1} className="sm-tour-ink" />
            ))}
            {drawn.paths.arrow.map((d, k) => (
              <path
                key={`a${k}`}
                d={d}
                pathLength={1}
                className="sm-tour-ink"
                style={{ animationDelay: `${0.35 + k * 0.05}s` }}
              />
            ))}
          </g>
        )}
      </svg>

      <AnimatePresence mode="wait">
        {drawn && (
          <motion.div
            key={i}
            className="sm-tour-note"
            style={{ left: drawn.a.note.left, top: drawn.a.note.top, width: NOTE_W }}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0, transition: { delay: 0.55, duration: 0.3, ease: EASE } }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
          >
            <Typed title={step.title} text={step.text} />
            <div className="sm-tour-nav">
              <span className="sm-tour-count">
                {i + 1} / {steps.length}
              </span>
              <button type="button" className="sm-tour-skip" onClick={onClose}>
                Skip tour
              </button>
              {i > 0 && (
                <button type="button" className="sm-tour-btn" onClick={back}>
                  Back
                </button>
              )}
              <button type="button" className="sm-tour-btn sm-tour-next" onClick={next} autoFocus>
                {last ? 'Done' : 'Next'}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/** Characters a second for the handwritten note: about the pace of the AI chat. */
const TYPE_RATE = 55;
/** Wait for the box and arrow to be drawn before writing. */
const TYPE_DELAY = 700;

/**
 * The note writes itself out, title then text, like the AI's replies (no
 * cursor). The full text is laid out invisibly underneath, so the note and its
 * buttons don't move while it types.
 */
function Typed({ title, text }: { title: string; text: string }) {
  const total = title.length + text.length;
  const [n, setN] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setN(total);
      return;
    }
    let frame = 0;
    const t0 = performance.now() + TYPE_DELAY;
    const step = (now: number) => {
      const next = Math.min(total, Math.max(0, Math.floor(((now - t0) * TYPE_RATE) / 1000)));
      setN(next);
      if (next < total) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [total]);

  const shownTitle = title.slice(0, n);
  const shownText = text.slice(0, Math.max(0, n - title.length));
  return (
    <div className="sm-tour-typed" aria-label={`${title}. ${text}`}>
      <div aria-hidden className="sm-tour-ghost">
        <p className="sm-tour-title">{title}</p>
        <p className="sm-tour-text">{text}</p>
      </div>
      <div aria-hidden className="sm-tour-live">
        <p className="sm-tour-title">{shownTitle}</p>
        <p className="sm-tour-text">{shownText}</p>
      </div>
    </div>
  );
}
