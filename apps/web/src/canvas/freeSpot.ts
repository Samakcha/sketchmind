export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const overlaps = (a: Rect, b: Rect, gap: number) =>
  a.x < b.x + b.width + gap &&
  b.x < a.x + a.width + gap &&
  a.y < b.y + b.height + gap &&
  b.y < a.y + a.height + gap;

/**
 * Where to put a new box of `size` near `start` without covering anything in `taken`.
 * Tries sliding down from `start` first (so a note stays next to what it's about),
 * then the column to the right of everything.
 */
export function findFreeSpot(
  taken: Rect[],
  size: { width: number; height: number },
  start: { x: number; y: number },
  { gap = 24, step = 40, tries = 40 } = {},
): { x: number; y: number } {
  const free = (x: number, y: number) => !taken.some((r) => overlaps({ x, y, ...size }, r, gap));
  for (let i = 0; i < tries; i++) {
    const y = start.y + i * step;
    if (free(start.x, y)) return { x: start.x, y };
  }
  const right = taken.length ? Math.max(...taken.map((r) => r.x + r.width)) + gap * 2 : start.x;
  return { x: Math.max(right, start.x), y: start.y };
}
