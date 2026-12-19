import { convertToExcalidrawElements } from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { SharedMindMap } from '@sketchmind/shared';
import type { ExcalidrawAPI } from './canvasOps';
import { boxStyle, penHex, placeWithTitle } from './drawFlow';
import { THEMES, type BoardTheme } from '../theme/blueprint';
import { FONT, layoutMindMap, type MapNode } from './mindMapLayout';

type Skeleton = Parameters<typeof convertToExcalidrawElements>[0];
type SkeletonEl = NonNullable<Skeleton>[number];

/** Text size of every label, measured by Excalidraw itself so boxes fit. */
function measure(labels: { text: string; fontSize: number }[]) {
  const els = convertToExcalidrawElements(
    labels.map((l, i) => ({ type: 'text' as const, x: 0, y: i * 100, ...l })),
  );
  return els.map((el) => ({ w: el.width, h: el.height }));
}

/**
 * Draw a mind map on the board as ordinary, editable shapes: an ellipse in the
 * middle, a box per branch in its own pen and fill, smaller boxes for topics
 * and plain text for details, joined by curved lines in the branch's pen.
 */
export function drawMindMap(
  api: ExcalidrawAPI,
  map: SharedMindMap,
  title: string,
  theme: BoardTheme,
) {
  const { nodes } = layoutMindMap(map, measure);
  const ink = THEMES[theme].defaultPen.hex;
  const branchPen = (i: number) => penHex(map.branches[i]?.color, theme);

  const skeleton: SkeletonEl[] = [];
  for (const n of nodes) {
    const pen = n.level === 0 ? ink : branchPen(n.branch);
    const fill = n.level === 1 ? map.branches[n.branch]?.fill : undefined;
    const style = boxStyle(pen, fill, theme);
    const label = {
      text: n.label,
      fontSize: FONT[n.level],
      strokeColor: n.level === 3 ? pen : style.text,
    };
    if (n.level === 3) {
      skeleton.push({
        type: 'text',
        id: n.id,
        x: n.x,
        y: n.y,
        ...label,
      } as SkeletonEl);
      continue;
    }
    skeleton.push({
      type: n.level === 0 ? 'ellipse' : 'rectangle',
      id: n.id,
      x: n.x,
      y: n.y,
      width: n.w,
      height: n.h,
      strokeColor: style.stroke,
      backgroundColor: style.backgroundColor,
      ...(style.fillStyle ? { fillStyle: style.fillStyle } : {}),
      strokeWidth: n.level === 0 ? 2 : 1,
      roundness: n.level === 0 ? null : { type: 3 },
      label,
    } as SkeletonEl);
  }

  // Curved lines from each parent's side to each child's facing side.
  const edge = (n: MapNode, side: 1 | -1) => ({
    x: side === 1 ? n.x + n.w : n.x,
    y: n.y + n.h / 2,
  });
  for (const parent of nodes) {
    for (const child of parent.children) {
      const from =
        parent.level === 0
          ? { x: parent.x + parent.w / 2 + (child.side * parent.w) / 2, y: parent.y + parent.h / 2 }
          : edge(parent, child.side);
      const to = edge(child, child.side === 1 ? -1 : 1);
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      skeleton.push({
        type: 'arrow',
        x: from.x,
        y: from.y,
        points: [
          [0, 0],
          [dx * 0.55, dy],
          [dx, dy],
        ],
        roundness: { type: 2 },
        startArrowhead: null,
        endArrowhead: null,
        strokeColor: branchPen(child.branch),
        strokeWidth: child.level === 1 ? 2 : 1,
        start: { id: parent.id },
        // Binding a line to plain text moves the text onto the line's end, so
        // details (text without a box) are left unbound.
        ...(child.level === 3 ? {} : { end: { id: child.id } }),
      } as SkeletonEl);
    }
  }

  const drawn = convertToExcalidrawElements(skeleton, { regenerateIds: true }).map((el) => ({
    ...el,
    roughness: 1,
  })) as ExcalidrawElement[];
  placeWithTitle(api, drawn, title, ink, 'center');
  return true;
}
