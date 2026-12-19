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
 * Outline, text and background for a box drawn in `stroke` with an optional fill.
 * The board's dark pen (black on blue, blue on black) is hard to read as small
 * text, so those boxes keep white labels; orange labels stay orange. Hatching is
 * in the box's own pen with a contrasting label; a pastel box is a sticky note
 * with dark text, and a dark outline unless it has its own pen.
 */
export function boxStyle(stroke: string, fill: SharedFill | undefined, theme: BoardTheme) {
  const ink = THEMES[theme].defaultPen.hex;
  const dark = THEMES[theme].pens.find((p) => p.id === 'black' || p.id === 'blue')!.hex;
  if (fill === 'hatch')
    return {
      stroke,
      text: stroke === ink ? dark : ink,
      backgroundColor: stroke,
      fillStyle: 'hachure' as const,
    };
  if (fill)
    return {
      stroke: stroke === ink ? NOTE_INK : stroke,
      text: NOTE_INK,
      backgroundColor: PASTELS[fill],
      fillStyle: 'solid' as const,
    };
  return { stroke, text: stroke === dark ? ink : stroke, backgroundColor: 'transparent' };
}

/** A pen name as this board's colour (black and blue swap to suit the board). */
export const penHex = (pen: PenColor['id'] | undefined, theme: BoardTheme) =>
  pen ? keepOnTheme(PENS[pen].hex, theme) : THEMES[theme].defaultPen.hex;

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
  place: PlaceOptions = {},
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
  const penOf = (id: string | undefined) =>
    penHex(id && Object.hasOwn(colors, id) ? colors[id] : undefined, theme);
  // Colour before converting: the skeleton still has the chart's box ids.
  const coloured = skeleton.map((el) => {
    if (el.type === 'arrow') {
      const label = el.label ? { label: { ...el.label, strokeColor: ink } } : {};
      return { ...el, ...label, strokeColor: ink, backgroundColor: 'transparent' } as typeof el;
    }
    const style = boxStyle(penOf(el.id), el.id ? fills[el.id] : undefined, theme);
    const label =
      'label' in el && el.label ? { label: { ...el.label, strokeColor: style.text } } : {};
    return {
      ...el,
      ...label,
      strokeColor: style.stroke,
      backgroundColor: style.backgroundColor,
      ...(style.fillStyle ? { fillStyle: style.fillStyle } : {}),
    } as typeof el;
  });
  const flow = convertToExcalidrawElements(coloured, { regenerateIds: true }).map((el) => ({
    ...el,
    roughness: 1,
  })) as ExcalidrawElement[];
  return placeWithTitle(api, flow, title, ink, 'left', place);
}

export interface PlaceOptions {
  /** Where the drawing's top-left should go (if it's free), e.g. where its last version was. */
  at?: { x: number; y: number };
  /** Marks every element as part of the drawing of this shared link, so an update can replace it. */
  share?: string;
}

/** The shared link an element was drawn for, if any. */
export const shareOf = (el: ExcalidrawElement): string | undefined =>
  (el.customData as { sketchmindShare?: string } | undefined)?.sketchmindShare;

/**
 * Put a drawing on the board with its title above it, next to what's already
 * there (or in view on an empty board), never on top of it, then show it.
 */
export function placeWithTitle(
  api: ExcalidrawAPI,
  drawing: ExcalidrawElement[],
  title: string,
  ink: string,
  align: 'left' | 'center' = 'left',
  { at, share }: PlaceOptions = {},
) {
  const [fx, fy, fx2] = getCommonBounds(drawing);
  const heading = title.trim()
    ? convertToExcalidrawElements([
        { type: 'text', x: fx, y: fy - 56, text: title.trim(), fontSize: 28, strokeColor: ink },
      ]).map((t) => (align === 'center' ? { ...t, x: (fx + fx2) / 2 - t.width / 2 } : t))
    : [];
  const group = [...heading, ...drawing] as ExcalidrawElement[];
  const [gx, gy, gx2, gy2] = getCommonBounds(group);

  // Next to what's on the board (or in view on an empty one), never on top of it.
  const existing = api.getSceneElements().filter((el) => !el.isDeleted);
  const taken = existing.map((el) => {
    const [x1, y1, x2, y2] = getCommonBounds([el]);
    return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
  });
  let start: { x: number; y: number };
  if (at) {
    start = at;
  } else if (existing.length) {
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
  if (![gx, gy, gx2, gy2, dx, dy].every(Number.isFinite)) {
    console.warn('[sketchmind] drawing not placed, bad bounds:', { gx, gy, gx2, gy2, dx, dy });
    return false;
  }
  const placed = group.map((el) => ({
    ...el,
    x: el.x + dx,
    y: el.y + dy,
    ...(share ? { customData: { ...el.customData, sketchmindShare: share } } : {}),
  }));

  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...placed],
    appState: { selectedElementIds: {} },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  api.scrollToContent(placed, { fitToViewport: true, viewportZoomFactor: 0.75, animate: true });
  console.info(
    '[sketchmind] drew',
    placed.length,
    'shapes at',
    Math.round(spot.x),
    Math.round(spot.y),
    'size',
    Math.round(gx2 - gx),
    'x',
    Math.round(gy2 - gy),
  );
  return true;
}
