import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  getCommonBounds,
} from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { ExcalidrawAPI } from './canvasOps';
import { findFreeSpot } from './freeSpot';
import type { SharedFill } from '@sketchmind/shared';

/** Excalidraw's own pastel background swatches. */
const PASTELS: Record<Exclude<SharedFill, 'hatch'>, string> = {
  yellow: '#ffec99',
  green: '#b2f2bb',
  blue: '#a5d8ff',
  pink: '#ffc9c9',
};
/** Text and outline on a pastel box (Excalidraw's black, which isn't one of our pens, so flipping the board leaves it). */
const NOTE_INK = '#1e1e1e';
import { keepOnTheme, PENS, THEMES, type BoardTheme, type PenColor } from '../theme/blueprint';

/**
 * Draw a Mermaid flowchart on the board as ordinary, editable shapes, in the
 * board's pen colour, with the plan's title above it, in an empty spot next to
 * what's already there. `colors` gives some boxes (by chart id) another pen;
 * a pen that doesn't belong on this board is swapped for its counterpart.
 * `fills` gives boxes a pastel background or hatching in their own pen.
 * Returns false if the chart couldn't be read.
 */
export async function drawFlow(
  api: ExcalidrawAPI,
  mermaid: string,
  title: string,
  theme: BoardTheme,
  colors: Record<string, PenColor['id']> = {},
  fills: Partial<Record<string, SharedFill>> = {},
): Promise<boolean> {
  // Loaded on first use: the converter is large.
  const { parseMermaidToExcalidraw } = await import('@excalidraw/mermaid-to-excalidraw');
  let skeleton;
  try {
    ({ elements: skeleton } = await parseMermaidToExcalidraw(mermaid, {
      themeVariables: { fontSize: '16px' },
    }));
  } catch {
    return false;
  }
  if (!skeleton?.length) return false;

  const ink = THEMES[theme].defaultPen.hex;
  const penOf = (id: string | undefined) => {
    const pen = id && Object.hasOwn(colors, id) ? PENS[colors[id]!] : undefined;
    return pen ? keepOnTheme(pen.hex, theme) : ink;
  };
  // The board's dark pen (black on blue, blue on black) is hard to read as
  // small text, so those boxes keep white labels; orange labels stay orange.
  const dark = THEMES[theme].pens.find((p) => p.id === 'black' || p.id === 'blue')!.hex;
  // Colour before converting: the skeleton still has the chart's box ids.
  const coloured = skeleton.map((el) => {
    let stroke = el.type === 'arrow' ? ink : penOf(el.id);
    const kind = el.type !== 'arrow' && el.id ? fills[el.id] : undefined;
    let text = stroke === dark ? ink : stroke;
    let fill: { backgroundColor: string; fillStyle?: 'hachure' | 'solid' } = {
      backgroundColor: 'transparent',
    };
    if (kind === 'hatch') {
      // Lines in the box's own pen; the text takes a contrasting pen to stay readable.
      fill = { backgroundColor: stroke, fillStyle: 'hachure' };
      text = stroke === ink ? dark : ink;
    } else if (kind) {
      // A pastel sticky-note box: dark text, and a dark outline unless it has its own pen.
      fill = { backgroundColor: PASTELS[kind], fillStyle: 'solid' };
      if (stroke === ink) stroke = NOTE_INK;
      text = NOTE_INK;
    }
    const label = 'label' in el && el.label ? { label: { ...el.label, strokeColor: text } } : {};
    return { ...el, ...label, ...fill, strokeColor: stroke } as typeof el;
  });
  const flow = convertToExcalidrawElements(coloured, { regenerateIds: true }).map((el) => ({
    ...el,
    roughness: 1,
  })) as ExcalidrawElement[];
  const [fx, fy] = getCommonBounds(flow);
  const heading = title.trim()
    ? convertToExcalidrawElements([
        { type: 'text', x: fx, y: fy - 56, text: title.trim(), fontSize: 28, strokeColor: ink },
      ])
    : [];
  const group = [...heading, ...flow] as ExcalidrawElement[];
  const [gx, gy, gx2, gy2] = getCommonBounds(group);

  // Next to what's on the board (or in view on an empty one), never on top of it.
  const existing = api.getSceneElements().filter((el) => !el.isDeleted);
  const taken = existing.map((el) => {
    const [x1, y1, x2, y2] = getCommonBounds([el]);
    return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
  });
  let start: { x: number; y: number };
  if (existing.length) {
    const [, minY, maxX] = getCommonBounds(existing);
    start = { x: maxX + 120, y: minY };
  } else {
    const { scrollX, scrollY, width, height, zoom } = api.getAppState();
    start = {
      x: -scrollX + width / zoom.value / 2 - (gx2 - gx) / 2,
      y: -scrollY + height / zoom.value / 2 - (gy2 - gy) / 2,
    };
  }
  const spot = findFreeSpot(taken, { width: gx2 - gx, height: gy2 - gy }, start, { gap: 60 });
  const dx = spot.x - gx;
  const dy = spot.y - gy;
  const placed = group.map((el) => ({ ...el, x: el.x + dx, y: el.y + dy }));

  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...placed],
    appState: { selectedElementIds: {} },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  api.scrollToContent(placed, { fitToViewport: true, viewportZoomFactor: 0.75, animate: true });
  return true;
}
