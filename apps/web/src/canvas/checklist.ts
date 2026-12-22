import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  newElementWith,
} from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { THEMES, type BoardTheme } from '../theme/blueprint';
import { placeOnBoard, wrapText, type ExcalidrawAPI } from './canvasOps';
import {
  DONE_TEXT_OPACITY,
  parseChecklist,
  taskBoxAt,
  toggleTask,
  type TaskData,
} from './checklistModel';

const FONT = 18;
const HEADING = 22;
const BOX = 20;
const TEXT_X = BOX + 14;
const ROW_GAP = 14;

type Skeleton = NonNullable<Parameters<typeof convertToExcalidrawElements>[0]>[number];

const newId = () => Math.random().toString(36).slice(2, 12);

/** Draw the AI's task list as a checklist with boxes that can be ticked. False if it holds no tasks. */
export function insertChecklist(api: ExcalidrawAPI, md: string, theme: BoardTheme): boolean {
  const lines = parseChecklist(md);
  if (!lines.some((l) => l.kind === 'task')) return false;
  const ink = THEMES[theme].defaultPen.hex;
  const group = newId();
  const els: ExcalidrawElement[] = [];
  const add = (skeleton: Skeleton, customData: Record<string, unknown>, opacity = 100) => {
    const [el] = convertToExcalidrawElements([
      { strokeColor: ink, ...skeleton, groupIds: [group], customData, opacity } as Skeleton,
    ]);
    els.push(el as ExcalidrawElement);
    return el as ExcalidrawElement;
  };

  let y = 0;
  lines.forEach((line, i) => {
    if (line.kind !== 'task') {
      const heading = line.kind === 'heading';
      if (heading && i) y += ROW_GAP;
      const text = heading ? line.text : `• ${line.text}`;
      const el = add(
        { type: 'text', x: 0, y, text: wrapText(text, 46), fontSize: heading ? HEADING : FONT },
        { smChecklist: true },
      );
      y += el.height + ROW_GAP;
      return;
    }
    const done = !!line.done;
    const row = newId();
    const data = (part: TaskData['part']) => ({ smTask: { row, part, done } });
    const text = add(
      { type: 'text', x: TEXT_X, y, text: wrapText(line.text, 46), fontSize: FONT },
      data('text'),
      done ? DONE_TEXT_OPACITY : 100,
    );
    // The box sits level with the first line of the text.
    const top = y + (FONT * 1.25 - BOX) / 2;
    add(
      {
        type: 'rectangle',
        x: 0,
        y: top,
        width: BOX,
        height: BOX,
        strokeWidth: 1,
        roughness: 1,
        roundness: { type: 3 },
      },
      data('box'),
    );
    add(
      {
        type: 'line',
        x: 4,
        y: top + BOX * 0.52,
        points: [
          [0, 0],
          [BOX * 0.22, BOX * 0.25],
          [BOX * 0.72, -BOX * 0.45],
        ],
        strokeColor: THEMES[theme].pens[2].hex,
        strokeWidth: 2,
        roughness: 1,
      } as Skeleton,
      data('tick'),
      done ? 100 : 0,
    );
    y += Math.max(text.height, BOX) + ROW_GAP;
  });

  placeOnBoard(api, els, { [group]: true });
  return true;
}

/** Tick or untick a task when its box is clicked. Returns the unsubscribe function. */
export function watchChecklists(api: ExcalidrawAPI): () => void {
  return api.onPointerUp((tool, down, event) => {
    if (tool.type !== 'selection' || event.button !== 0) return;
    if (down.drag.hasOccurred || down.resize.isResizing) return;
    if (event.shiftKey || down.withCmdOrCtrl || api.getAppState().viewModeEnabled) return;
    const box = taskBoxAt(api.getSceneElements(), down.origin.x, down.origin.y);
    if (!box || box.locked) return;
    // After Excalidraw has finished with the click, so its selection doesn't win.
    setTimeout(() => {
      const changes = toggleTask(api.getSceneElements(), box);
      api.updateScene({
        elements: api.getSceneElementsIncludingDeleted().map((el) => {
          const change = changes.get(el.id);
          return change ? newElementWith(el, change) : el;
        }),
        appState: { selectedElementIds: {}, selectedGroupIds: {} },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
    });
  });
}
