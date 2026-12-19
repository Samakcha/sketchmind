import type { SharedMindMap } from '@sketchmind/shared';

// Mind map layout, kept apart from Excalidraw so it can be tested on its own.

/** Font size for each level: centre, branch, topic, detail. */
export const FONT = [32, 22, 18, 16] as const;
/** Padding inside the box at each level (details have no box). */
const PAD: readonly [number, number][] = [
  [44, 30],
  [18, 12],
  [12, 8],
  [0, 0],
];
/** Horizontal gap from a parent's edge to its children, per child level. */
const GAP_X = [0, 110, 64, 44] as const;
/** Vertical gap between siblings, per level. */
const GAP_Y = [0, 36, 16, 6] as const;

export interface MapNode {
  label: string;
  level: 0 | 1 | 2 | 3;
  children: MapNode[];
  /** Index of the branch it belongs to (-1 for the centre). */
  branch: number;
  w: number;
  h: number;
  /** Height of the node and everything under it. */
  block: number;
  x: number;
  y: number;
  side: 1 | -1;
  id: string;
}

function toTree(map: SharedMindMap): MapNode {
  let n = 0;
  const node = (
    label: string,
    level: MapNode['level'],
    branch: number,
    children: MapNode[] = [],
  ): MapNode => ({
    label,
    level,
    branch,
    children,
    w: 0,
    h: 0,
    block: 0,
    x: 0,
    y: 0,
    side: 1,
    id: `mm-${n++}`,
  });
  return node(
    map.center,
    0,
    -1,
    map.branches.map((b, bi) =>
      node(
        b.label,
        1,
        bi,
        (b.topics ?? []).map((t) =>
          node(
            t.label,
            2,
            bi,
            (t.details ?? []).map((d) => node(d, 3, bi)),
          ),
        ),
      ),
    ),
  );
}

const all = (n: MapNode): MapNode[] => [n, ...n.children.flatMap(all)];

/** Height of each node's block: itself, or its children stacked, whichever is taller. */
function sizeBlocks(n: MapNode): number {
  const kids = n.children.map(sizeBlocks);
  const stacked =
    kids.reduce((a, b) => a + b, 0) +
    GAP_Y[Math.min(n.level + 1, 3) as 1 | 2 | 3] * Math.max(0, kids.length - 1);
  n.block = Math.max(n.h, stacked);
  return n.block;
}

/** Lay out one node's children in a column beside it, centred on it. */
function placeChildren(n: MapNode) {
  if (!n.children.length) return;
  const gapY = GAP_Y[Math.min(n.level + 1, 3) as 1 | 2 | 3];
  const stacked = n.children.reduce((a, c) => a + c.block, 0) + gapY * (n.children.length - 1);
  let y = n.y + n.h / 2 - stacked / 2;
  const gapX = GAP_X[Math.min(n.level + 1, 3) as 1 | 2 | 3];
  for (const c of n.children) {
    c.side = n.side;
    c.x = n.side === 1 ? n.x + n.w + gapX : n.x - gapX - c.w;
    c.y = y + c.block / 2 - c.h / 2;
    y += c.block + gapY;
    placeChildren(c);
  }
}

/**
 * Lay out a mind map: the centre in the middle, branches split between the
 * right and left sides (balanced by height), and each branch's topics and
 * details fanning out away from the centre. Pure, for tests.
 */
export function layoutMindMap(
  map: SharedMindMap,
  /** Text size of each label (Excalidraw measures them in the app). */
  measure: (labels: { text: string; fontSize: number }[]) => { w: number; h: number }[],
) {
  const root = toTree(map);
  const nodes = all(root);
  const measured = measure(nodes.map((n) => ({ text: n.label, fontSize: FONT[n.level] })));
  nodes.forEach((n, i) => {
    const [px, py] = PAD[n.level]!;
    const { w, h } = measured[i]!;
    // Text fits in the middle of an ellipse only if the ellipse is about √2 times bigger.
    n.w = n.level === 0 ? w * 1.42 + px : w + px * 2;
    n.h = n.level === 0 ? h * 1.42 + py : h + py * 2;
  });
  sizeBlocks(root);
  root.x = -root.w / 2;
  root.y = -root.h / 2;

  // Balance the two sides: each branch goes to the shorter side, first right.
  const sides: { [k in 1 | -1]: MapNode[] } = { 1: [], [-1]: [] };
  const height = { 1: 0, [-1]: 0 } as Record<1 | -1, number>;
  for (const b of root.children) {
    const side: 1 | -1 = height[1] <= height[-1] ? 1 : -1;
    sides[side].push(b);
    height[side] += b.block + GAP_Y[1];
  }
  for (const side of [1, -1] as const) {
    const fake: MapNode = { ...root, side, children: sides[side] };
    placeChildren(fake);
  }
  return { root, nodes };
}
