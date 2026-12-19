import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { LuMenu, LuRedo2, LuStickyNote, LuTrash2, LuUndo2 } from 'react-icons/lu';
import type { IconType } from 'react-icons';

export type RadialChoice = 'note' | 'redo' | 'bin' | 'undo';

const OUTER = 84;
const INNER = 32;
const GAP = 5; // degrees between segments

/** Top Note, right Redo, bottom Bin, left Undo: a compass. Angles in degrees, 0 = up, clockwise. */
const SEGMENTS: { id: RadialChoice; at: number; icon: IconType }[] = [
  { id: 'note', at: 0, icon: LuStickyNote },
  { id: 'redo', at: 90, icon: LuRedo2 },
  { id: 'bin', at: 180, icon: LuTrash2 },
  { id: 'undo', at: 270, icon: LuUndo2 },
];

const polar = (deg: number, r: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [Math.cos(a) * r, Math.sin(a) * r] as const;
};

/** How round each segment's corners are (px). */
const ROUND = 9;

/**
 * A ring segment from `a0` to `a1` degrees with soft, rounded corners. The
 * shape is drawn ROUND px inside its edges and stroked ROUND*2 wide in its
 * own colour with round joins, which puts it back to full size with every
 * corner rounded.
 */
function segment(a0: number, a1: number) {
  const ro = OUTER - ROUND;
  const ri = INNER + ROUND;
  // Pull the sides in by ROUND px (as an angle at each radius).
  const deg = (px: number, r: number) => (px / r) * (180 / Math.PI);
  const [x0, y0] = polar(a0 + deg(ROUND, ro), ro);
  const [x1, y1] = polar(a1 - deg(ROUND, ro), ro);
  const [x2, y2] = polar(a1 - deg(ROUND, ri), ri);
  const [x3, y3] = polar(a0 + deg(ROUND, ri), ri);
  return `M${x0} ${y0} A${ro} ${ro} 0 0 1 ${x1} ${y1} L${x2} ${y2} A${ri} ${ri} 0 0 0 ${x3} ${y3}Z`;
}

/** Which segment a point (relative to the centre) is over, if any. */
export function segmentAt(dx: number, dy: number): RadialChoice | null {
  const d = Math.hypot(dx, dy);
  if (d < INNER || d > OUTER + 12) return null;
  const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;
  return SEGMENTS[Math.round(deg / 90) % 4]!.id;
}

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The circle menu that opens on a middle-button click: Note, Redo, Bin and
 * Undo around the pointer. It morphs out of the pointer, the dark hub first
 * and then each segment in turn, sweeping round. Pick one by clicking it.
 */
export function RadialMenu({
  x,
  y,
  labels,
  disabled,
  onPick,
  onClose,
}: {
  x: number;
  y: number;
  labels: Record<RadialChoice, string>;
  disabled?: Partial<Record<RadialChoice, boolean>>;
  onPick: (c: RadialChoice) => void;
  onClose: () => void;
}) {
  const [hover, setHover] = useState<RadialChoice | null>(null);

  useEffect(() => {
    const rel = (e: PointerEvent) => segmentAt(e.clientX - x, e.clientY - y);
    const move = (e: PointerEvent) => setHover(rel(e));
    // Clicking a segment picks it (left button).
    const up = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const c = rel(e);
      if (c && !disabled?.[c]) onPick(c);
    };
    // A press outside closes it; so does the middle button anywhere (its
    // release opens a fresh one, which morphs out again).
    const down = (e: PointerEvent) => {
      if (e.button === 1 || !rel(e)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key);
    };
  }, [x, y, disabled, onPick, onClose]);

  const label = hover ? labels[hover] : null;
  return (
    <motion.div
      className="sm-radial"
      style={{ left: x, top: y }}
      exit={{ opacity: 0, scale: 0.85, transition: { duration: 0.1 } }}
      role="menu"
      aria-label="Quick actions"
    >
      <svg
        width={OUTER * 2 + 4}
        height={OUTER * 2 + 4}
        viewBox={`${-OUTER - 2} ${-OUTER - 2} ${OUTER * 2 + 4} ${OUTER * 2 + 4}`}
      >
        {SEGMENTS.map((s, i) => {
          const off = disabled?.[s.id];
          const [ix, iy] = polar(s.at, (OUTER + INNER) / 2);
          const Icon = s.icon;
          return (
            <motion.g
              key={s.id}
              initial={reduced() ? false : { scale: 0.2, rotate: -40, opacity: 0 }}
              animate={{ scale: hover === s.id && !off ? 1.06 : 1, rotate: 0, opacity: 1 }}
              transition={{
                type: 'spring',
                stiffness: 420,
                damping: 26,
                delay: hover ? 0 : 0.06 + i * 0.07,
              }}
              role="menuitem"
              aria-label={labels[s.id]}
              aria-disabled={off || undefined}
              className="sm-radial-seg"
              data-hover={hover === s.id || undefined}
              data-off={off || undefined}
            >
              {/* Makes every segment's box the whole wheel, so each grows out of the centre. */}
              <circle r={OUTER} fill="none" pointerEvents="none" />
              <path d={segment(s.at - 45 + GAP / 2, s.at + 45 - GAP / 2)} />
              <foreignObject x={ix - 11} y={iy - 11} width={22} height={22}>
                <Icon size={22} aria-hidden />
              </foreignObject>
            </motion.g>
          );
        })}
        <motion.g
          initial={reduced() ? false : { scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ type: 'spring', stiffness: 600, damping: 24 }}
        >
          <circle r={INNER - 6} className="sm-radial-hub" />
          <foreignObject x={-9} y={-9} width={18} height={18} className="sm-radial-hub-icon">
            <LuMenu size={18} aria-hidden />
          </foreignObject>
        </motion.g>
      </svg>
      {label && hover && <Label at={SEGMENTS.find((s) => s.id === hover)!.at} text={label} />}
    </motion.div>
  );
}

/**
 * The hovered option's name, just outside the wheel beside that option: above
 * Note, right of Redo, below Bin, left of Undo.
 */
function Label({ at, text }: { at: number; text: string }) {
  const [dx, dy] = polar(at, OUTER + 10);
  // Anchor the pill on its side nearest the wheel.
  const shift =
    { 0: '-50% -100%', 90: '0 -50%', 180: '-50% 0', 270: '-100% -50%' }[at] ?? '-50% -50%';
  return (
    <motion.div
      key={at}
      className="sm-radial-label"
      style={{ left: `calc(50% + ${dx}px)`, top: `calc(50% + ${dy}px)`, translate: shift }}
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.12 }}
    >
      {text}
    </motion.div>
  );
}
