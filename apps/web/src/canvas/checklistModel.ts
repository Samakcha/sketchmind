import type { SceneElement } from '@sketchmind/shared';
import { stripRefs } from './text';

// Checklists on the board, kept pure so they can be tested without Excalidraw.
// Each task is a box, a tick (invisible until done), its text, and once done a line through
// every line of that text. They share a `row`, and the whole list is one Excalidraw group.

export type ChecklistLine = { kind: 'heading' | 'task' | 'note'; text: string; done?: boolean };

/** What we store on the elements of a task (Excalidraw keeps `customData` as is). */
export interface TaskData {
  row: string;
  part: 'box' | 'tick' | 'text' | 'strike';
  done: boolean;
}

/** An element as far as checklists care. */
export interface ChecklistEl {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle?: number;
  isDeleted?: boolean;
  groupIds?: readonly string[];
  customData?: Record<string, unknown>;
}

export const DONE_TEXT_OPACITY = 50;

/** The AI's task list as lines to draw. Headings without anything under them are dropped. */
export function parseChecklist(md: string): ChecklistLine[] {
  const lines: ChecklistLine[] = [];
  for (const raw of md.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('```')) continue;
    const task = line.match(/^(?:[-*+]|\d+[.)])\s+\[([ xX])\]\s+(.+)$/);
    const heading = line.match(/^#{1,6}\s+(.+)$/);
    const text = stripRefs(task?.[2] ?? heading?.[1] ?? line.replace(/^(?:[-*+]|\d+[.)])\s+/, ''))
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .trim();
    if (!text) continue;
    if (task) lines.push({ kind: 'task', text, done: task[1] !== ' ' });
    else lines.push({ kind: heading ? 'heading' : 'note', text });
  }
  return lines.filter(
    (l, i) => l.kind !== 'heading' || (lines[i + 1] && lines[i + 1]!.kind !== 'heading'),
  );
}

export function taskOf(el: { customData?: Record<string, unknown> }): TaskData | null {
  const t = el.customData?.smTask as Partial<TaskData> | undefined;
  return t && typeof t.row === 'string' && t.part ? (t as TaskData) : null;
}

const isListPart = (el: { customData?: Record<string, unknown> }) =>
  !!el.customData?.smChecklist || !!taskOf(el);

const SLACK = 5;

/** The checkbox under a point on the board, topmost first, or null. */
export function taskBoxAt<T extends ChecklistEl>(
  elements: readonly T[],
  x: number,
  y: number,
): T | null {
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i]!;
    if (el.isDeleted || taskOf(el)?.part !== 'box') continue;
    // Turn the point back by the box's own rotation around its centre.
    const dx = x - (el.x + el.width / 2);
    const dy = y - (el.y + el.height / 2);
    const cos = Math.cos(-(el.angle ?? 0));
    const sin = Math.sin(-(el.angle ?? 0));
    if (
      Math.abs(dx * cos - dy * sin) <= el.width / 2 + SLACK &&
      Math.abs(dx * sin + dy * cos) <= el.height / 2 + SLACK
    )
      return el;
  }
  return null;
}

/**
 * What changes when a checkbox is clicked: element id → its new opacity (if any) and data.
 * The lines through the text are included, but drawing or removing them is up to the caller.
 */
export function toggleTask(
  elements: readonly ChecklistEl[],
  box: ChecklistEl,
): Map<string, { opacity?: number; customData: Record<string, unknown> }> {
  const task = taskOf(box);
  const out = new Map<string, { opacity?: number; customData: Record<string, unknown> }>();
  if (!task) return out;
  const done = !task.done;
  for (const el of elements) {
    const t = taskOf(el);
    if (!t || t.row !== task.row) continue;
    // A copied list has the same rows but its own group, so it ticks on its own.
    if (box.groupIds?.length && !el.groupIds?.some((g) => box.groupIds!.includes(g))) continue;
    out.set(el.id, {
      customData: { ...el.customData, smTask: { ...t, done } },
      ...(t.part === 'tick' ? { opacity: done ? 100 : 0 } : {}),
      ...(t.part === 'text' ? { opacity: done ? DONE_TEXT_OPACITY : 100 } : {}),
    });
  }
  return out;
}

export interface Strike {
  x: number;
  y: number;
  /** From the start of the line, like Excalidraw's own points. */
  points: [number, number][];
  angle: number;
}

/** Small repeatable random numbers (0 to 1) from a seed. */
function randomFrom(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Distance between the bends of a crossing-out line. */
const BEND = 26;

/**
 * A quick pen stroke across a line of text: a little tilted and wavy, starting just before the
 * words and running just past them. The same seed always gives the same stroke.
 */
function penStroke(width: number, lineHeight: number, seed: number) {
  const rand = randomFrom(seed);
  const spread = (size: number) => (rand() * 2 - 1) * size * lineHeight;
  const before = 2 + rand() * 4;
  const length = before + width + 3 + rand() * 6;
  const start = spread(0.07);
  const tilt = spread(0.11);
  const wave = (0.05 + rand() * 0.04) * lineHeight;
  const period = 80 + rand() * 60;
  const phase = rand() * Math.PI * 2;
  const yAt = (d: number) =>
    start + (tilt * d) / length + wave * Math.sin((d / period) * Math.PI * 2 + phase);
  return { before, length, yAt };
}

/**
 * The lines that cross out a text, one per line of it, drawn up to `progress` (0 to 1) the way
 * a pen would: left to right, one line after the other. `widths` are the lines' widths, and
 * `seeds` decide how each one wobbles.
 */
export function strikesFor(
  text: Pick<ChecklistEl, 'x' | 'y' | 'width' | 'height' | 'angle'>,
  widths: readonly number[],
  seeds: readonly number[],
  progress: number,
): Strike[] {
  const angle = text.angle ?? 0;
  const lineHeight = text.height / Math.max(1, widths.length);
  const cx = text.x + text.width / 2;
  const cy = text.y + text.height / 2;
  const strokes = widths.map((w, i) => penStroke(w, lineHeight, seeds[i] ?? i));
  let left = strokes.reduce((sum, s) => sum + s.length, 0) * progress;
  return strokes.map(({ before, length, yAt }, i) => {
    const drawn = Math.max(0, Math.min(length, left));
    left -= drawn;
    // The bends stay put while the line grows, so it doesn't wriggle as it's drawn.
    const points: [number, number][] = [[0, 0]];
    for (let d = BEND; d < drawn - BEND / 4; d += BEND) points.push([d, yAt(d) - yAt(0)]);
    points.push([drawn, yAt(drawn) - yAt(0)]);
    // Excalidraw turns every element around its own centre: turn this one's centre with the text.
    const ys = points.map((p) => p[1]);
    const midY = (Math.min(...ys) + Math.max(...ys)) / 2;
    const dx = text.x - before + drawn / 2 - cx;
    const dy = text.y + (i + 0.55) * lineHeight + yAt(0) + midY - cy;
    return {
      x: cx + dx * Math.cos(angle) - dy * Math.sin(angle) - drawn / 2,
      y: cy + dx * Math.sin(angle) + dy * Math.cos(angle) - midY,
      points,
      angle,
    };
  });
}

/**
 * Checklists as the AI should see them: "[x] Task" notes, without the loose boxes and ticks.
 * With `omit`, they're left out (so tasks aren't made from an earlier task list), unless
 * there is nothing else to look at.
 */
export function checklistsForAI<T extends SceneElement & { customData?: Record<string, unknown> }>(
  elements: readonly T[],
  selected: Set<string>,
  omit: boolean,
): T[] {
  if (omit) {
    const rest = elements.filter((el) => !isListPart(el));
    if (rest.some((el) => !el.isDeleted && (!selected.size || selected.has(el.id)))) return rest;
  }
  const out: T[] = [];
  for (const el of elements) {
    const t = taskOf(el);
    if (!t) out.push(el);
    else if (t.part === 'text') {
      const text = `[${t.done ? 'x' : ' '}] ${el.originalText ?? el.text ?? ''}`;
      out.push({ ...el, text, originalText: text });
    }
  }
  return out;
}
