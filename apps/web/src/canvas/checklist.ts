import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  newElementWith,
} from '@excalidraw/excalidraw';
import type {
  ExcalidrawElement,
  ExcalidrawLinearElement,
  ExcalidrawTextElement,
} from '@excalidraw/excalidraw/element/types';
import { THEMES, type BoardTheme } from '../theme/blueprint';
import { placeOnBoard, wrapText, type ExcalidrawAPI } from './canvasOps';
import {
  DONE_TEXT_OPACITY,
  parseChecklist,
  strikesFor,
  taskBoxAt,
  taskOf,
  toggleTask,
  type TaskData,
} from './checklistModel';

const FONT = 18;
const HEADING = 22;
const BOX = 20;
const TEXT_X = BOX + 14;
const ROW_GAP = 14;

type Skeleton = NonNullable<Parameters<typeof convertToExcalidrawElements>[0]>[number];

/** How long crossing a task out takes, and taking the line away again, in ms. */
const STRIKE_MS = 950;
const UNSTRIKE_MS = 500;

const newId = () => Math.random().toString(36).slice(2, 12);

/** Width of each line of a text. Scaled to the element's own width, so any font or size fits. */
function lineWidths(text: ExcalidrawTextElement): number[] {
  const lines = text.text.split('\n');
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return lines.map(() => text.width);
  ctx.font = '20px Excalifont, sans-serif';
  const measured = lines.map((l) => ctx.measureText(l.trimEnd()).width);
  const widest = Math.max(...measured, 1);
  return measured.map((w) => (w / widest) * text.width);
}

type Line = ExcalidrawLinearElement;

/** New lines through a task's text, drawn up to `progress`. */
function newStrikes(text: ExcalidrawTextElement, row: string, progress: number): Line[] {
  const widths = lineWidths(text);
  const seeds = widths.map(() => Math.floor(Math.random() * 2 ** 31));
  return strikesFor(text, widths, seeds, progress).map((s, i) => {
    const [el] = convertToExcalidrawElements([
      {
        type: 'line',
        x: s.x,
        y: s.y,
        points: s.points,
        strokeColor: text.strokeColor,
        strokeWidth: 2,
        roughness: 0,
        roundness: { type: 2 },
        groupIds: text.groupIds,
        customData: { smTask: { row, part: 'strike', done: true } },
      } as Skeleton,
    ]);
    // The seed is kept on the line, so it's redrawn with the same wobble.
    return { ...el, seed: seeds[i]!, angle: s.angle, frameId: text.frameId } as Line;
  });
}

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
    if (done) els.push(...newStrikes(text as ExcalidrawTextElement, row, 1));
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

/** Starts and stops softly, at an even pace in between. */
const ease = (t: number) => (1 - Math.cos(Math.PI * Math.min(1, t))) / 2;

/**
 * Tick or untick a task: the tick shows at once, then a line runs through the text (or back
 * out of it). Returns a function that jumps to the end.
 */
function animateToggle(api: ExcalidrawAPI, box: ExcalidrawElement): () => void {
  const scene = api.getSceneElements();
  const changes = toggleTask(scene, box);
  const task = taskOf(box);
  const parts: ExcalidrawElement[] = scene.filter((el) => changes.has(el.id));
  const text = parts.find((el): el is ExcalidrawTextElement => el.type === 'text');
  if (!task) return () => {};
  const done = !task.done;
  const widths = text ? lineWidths(text) : [];
  const old = parts.filter((el): el is Line => taskOf(el)?.part === 'strike');
  const strikes = done && text ? newStrikes(text, task.row, 0) : old;
  const seeds = strikes.map((el) => el.seed);
  // Lines left from an earlier version of the text would be in the way.
  const stale = new Set(done ? old.map((el) => el.id) : []);

  const draw = (t: number, record = false) => {
    const last = t >= 1;
    const progress = done ? ease(t) : 1 - ease(t);
    const shapes = text ? strikesFor(text, widths, seeds, progress) : [];
    const strikeAt = (el: Line, i: number): Line => {
      const s = shapes[i];
      if (!s) return newElementWith(el, { isDeleted: true });
      const points = s.points as unknown as Line['points'];
      const ys = s.points.map((p) => p[1]);
      const width = s.points.at(-1)![0];
      const height = Math.max(...ys) - Math.min(...ys);
      const isDeleted = last && !done;
      return newElementWith(el, { x: s.x, y: s.y, width, height, points, isDeleted });
    };
    const elements = api.getSceneElementsIncludingDeleted().flatMap((el): ExcalidrawElement[] => {
      if (stale.has(el.id)) return [newElementWith(el, { isDeleted: true })];
      const i = strikes.findIndex((s) => s.id === el.id);
      if (i >= 0) return [strikeAt(el as Line, i)];
      const change = changes.get(el.id);
      if (!change) return [el];
      if (el.id !== text?.id) return [newElementWith(el, change)];
      const opacity = Math.round(100 - (100 - DONE_TEXT_OPACITY) * progress);
      const next = newElementWith(el, { ...change, opacity });
      return done && record ? [next, ...strikes.map(strikeAt)] : [next];
    });
    api.updateScene({
      elements,
      ...(record ? { appState: { selectedElementIds: {}, selectedGroupIds: {} } } : {}),
      captureUpdate: record ? CaptureUpdateAction.IMMEDIATELY : CaptureUpdateAction.NEVER,
    });
  };

  let frame = 0;
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(frame);
    draw(1);
  };
  // The end result goes into the undo history first, as one step. The frames after it are only
  // for show, and the last one lands on that same result.
  draw(1, true);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return finish;
  draw(0);
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.max(0, (now - start) / (done ? STRIKE_MS : UNSTRIKE_MS));
    if (t >= 1) return finish();
    draw(t);
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return finish;
}

/** Tick or untick a task when its box is clicked. Returns the unsubscribe function. */
export function watchChecklists(api: ExcalidrawAPI): () => void {
  let finish = () => {};
  // Anything else the user does starts from the finished state, undo included.
  const settle = () => finish();
  window.addEventListener('pointerdown', settle, true);
  window.addEventListener('keydown', settle, true);
  const off = api.onPointerUp((tool, down, event) => {
    if (tool.type !== 'selection' || event.button !== 0) return;
    if (down.drag.hasOccurred || down.resize.isResizing) return;
    if (event.shiftKey || down.withCmdOrCtrl || api.getAppState().viewModeEnabled) return;
    const box = taskBoxAt(api.getSceneElements(), down.origin.x, down.origin.y);
    if (!box || box.locked) return;
    // After Excalidraw has finished with the click, so its selection doesn't win.
    setTimeout(() => {
      finish();
      const now = api.getSceneElements().find((el) => el.id === box.id);
      if (now) finish = animateToggle(api, now);
    });
  });
  return () => {
    off();
    finish();
    window.removeEventListener('pointerdown', settle, true);
    window.removeEventListener('keydown', settle, true);
  };
}
