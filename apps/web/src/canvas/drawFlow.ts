import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  getCommonBounds,
} from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { ExcalidrawAPI } from './canvasOps';
import { findFreeSpot } from './freeSpot';
import { THEMES, type BoardTheme } from '../theme/blueprint';

/**
 * Draw a Mermaid flowchart on the board as ordinary, editable shapes, in the
 * board's pen colour, with the plan's title above it, in an empty spot next to
 * what's already there. Returns false if the chart couldn't be read.
 */
export async function drawFlow(
  api: ExcalidrawAPI,
  mermaid: string,
  title: string,
  theme: BoardTheme,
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
  const flow = convertToExcalidrawElements(skeleton, { regenerateIds: true }).map((el) => ({
    ...el,
    strokeColor: ink,
    backgroundColor: 'transparent',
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
