import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  getCommonBounds,
} from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { selectionToGraph, type BoardGraph } from '@sketchmind/shared';
import { THEMES, type BoardTheme } from '../theme/blueprint';

export type ExcalidrawAPI = ExcalidrawImperativeAPI;

export function selectedIdsOf(api: ExcalidrawAPI): Set<string> {
  return new Set(
    Object.entries(api.getAppState().selectedElementIds)
      .filter(([, on]) => on)
      .map(([id]) => id),
  );
}

/** Snapshot the current selection (or whole board) as a graph. */
export function captureGraph(api: ExcalidrawAPI): BoardGraph {
  return selectionToGraph(api.getSceneElements(), selectedIdsOf(api));
}

/** Snapshot the whole board as a graph, ignoring the selection. */
export function captureWholeBoard(api: ExcalidrawAPI): BoardGraph {
  return selectionToGraph(api.getSceneElements(), new Set());
}

/** Select the elements behind these short ids and zoom to them. Colours are never changed. */
export function focusShortIds(
  api: ExcalidrawAPI,
  refs: Record<string, string>,
  shortIds: string[],
) {
  const ids = new Set(shortIds.map((s) => refs[s]).filter((x): x is string => !!x));
  const elements = api.getSceneElements().filter((el) => ids.has(el.id));
  if (!elements.length) {
    api.setToast({
      message: 'Those items are no longer on the board.',
      duration: 2500,
      closable: true,
    });
    return;
  }
  api.updateScene({
    appState: {
      selectedElementIds: Object.fromEntries(elements.map((el) => [el.id, true as const])),
    },
    captureUpdate: CaptureUpdateAction.NEVER,
  });
  api.scrollToContent(elements, { fitToContent: true, animate: true, duration: 350, maxZoom: 1.4 });
}

/** Markdown → plain text that reads well as a note on the board. */
export function markdownToPlain(md: string): string {
  return md
    .replace(/```[a-z]*\n?/gi, '')
    .replace(/\s*\[(n|a|g)\d+\]/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/(^|\W)_(\S.*?)_(?=\W|$)/g, '$1$2')
    .replace(/(^|\W)\*(\S.*?)\*(?=\W|$)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^[ \t]*[-*+][ \t]+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Hard-wrap long lines so an inserted note doesn't become one very wide line. */
export function wrapText(text: string, width = 64): string {
  return text
    .split('\n')
    .map((line) => {
      if (line.length <= width) return line;
      const indent = line.startsWith('• ') ? '  ' : '';
      const words = line.split(' ');
      const out: string[] = [];
      let cur = '';
      for (const w of words) {
        if (cur && (cur + ' ' + w).length > width) {
          out.push(cur);
          cur = indent + w;
        } else cur = cur ? `${cur} ${w}` : w;
      }
      if (cur) out.push(cur);
      return out.join('\n');
    })
    .join('\n');
}

/** Add `text` as a note next to the current selection (or to the right of everything). */
export function insertNote(api: ExcalidrawAPI, text: string, theme: BoardTheme) {
  const all = api.getSceneElements();
  const selected = selectedIdsOf(api);
  const anchor: readonly ExcalidrawElement[] = selected.size
    ? all.filter((el) => selected.has(el.id))
    : all;
  let x: number;
  let y: number;
  if (anchor.length) {
    const [, minY, maxX] = getCommonBounds(anchor);
    x = maxX + 60;
    y = minY;
  } else {
    const { scrollX, scrollY, width, height, zoom } = api.getAppState();
    x = -scrollX + width / zoom.value / 4;
    y = -scrollY + height / zoom.value / 4;
  }
  const [note] = convertToExcalidrawElements([
    {
      type: 'text',
      x,
      y,
      text: wrapText(markdownToPlain(text)),
      fontSize: 16,
      strokeColor: THEMES[theme].defaultPen.hex,
    },
  ]);
  if (!note) return;
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), note],
    appState: { selectedElementIds: { [note.id]: true } },
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  api.scrollToContent([note], { animate: true, duration: 300 });
}
