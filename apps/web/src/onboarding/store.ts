import { useSyncExternalStore } from 'react';

/** The four things a first flow is made of, in the order the checklist shows them. */
export const FLOW_STEPS = ['box', 'arrow', 'flip', 'summary'] as const;
export type FlowStep = (typeof FLOW_STEPS)[number];

/**
 * First-run state, kept in localStorage like the prefs.
 * - welcomed: the welcome card has been answered (Show me around or Skip).
 * - checklist: hidden, open as a card, or collapsed to a small badge.
 * - done: which first-flow steps the user has already done.
 */
export interface Onboarding {
  welcomed: boolean;
  checklist: 'hidden' | 'open' | 'collapsed';
  done: Record<FlowStep, boolean>;
}

const KEY = 'sketchmind:onboarding';
const NONE_DONE: Record<FlowStep, boolean> = {
  box: false,
  arrow: false,
  flip: false,
  summary: false,
};
const DEFAULTS: Onboarding = { welcomed: false, checklist: 'hidden', done: NONE_DONE };

function read(): Onboarding {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Onboarding>;
    const checklist = ['open', 'collapsed'].includes(raw.checklist as string)
      ? (raw.checklist as Onboarding['checklist'])
      : 'hidden';
    const done = { ...NONE_DONE };
    for (const s of FLOW_STEPS) done[s] = raw.done?.[s] === true;
    return { welcomed: raw.welcomed === true, checklist, done };
  } catch {
    return DEFAULTS;
  }
}

let current = read();
const listeners = new Set<() => void>();

export function setOnboarding(patch: Partial<Onboarding>) {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Private mode or full storage: keep in memory only.
  }
  listeners.forEach((l) => l());
}

export function getOnboarding(): Onboarding {
  return current;
}

export function useOnboarding(): Onboarding {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => current,
  );
}

/** Tick off a first-flow step. Cheap to call often: does nothing once it's done. */
export function markStep(step: FlowStep) {
  if (current.done[step]) return;
  setOnboarding({ done: { ...current.done, [step]: true } });
}

/** Every first-flow step is done. */
export const checklistDone = ({ done }: Pick<Onboarding, 'done'>) =>
  FLOW_STEPS.every((s) => done[s]);

/** Show the checklist. Starts over if every step was already done. */
export function showChecklist() {
  setOnboarding({ checklist: 'open', ...(checklistDone(current) ? { done: NONE_DONE } : {}) });
}

interface SceneEl {
  type: string;
  isDeleted?: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  points?: readonly (readonly [number, number])[];
  startBinding?: unknown;
  endBinding?: unknown;
}

const SHAPES = new Set(['rectangle', 'diamond', 'ellipse']);

/**
 * Which steps a scene completes: a box (or other shape), and an arrow joining
 * two shapes. An arrow counts when Excalidraw bound both ends, or when its
 * ends simply lie on two different shapes (arrows drawn from inside a shape
 * aren't always bound).
 */
export function stepsInScene(elements: readonly SceneEl[]): FlowStep[] {
  const out: FlowStep[] = [];
  const live = elements.filter((e) => !e.isDeleted);
  const shapes = live.filter((e) => SHAPES.has(e.type));
  if (shapes.length) out.push('box');
  const M = 12; // a little slack around each shape
  const hit = (x: number, y: number) =>
    shapes.findIndex(
      (s) => x >= s.x - M && x <= s.x + s.width + M && y >= s.y - M && y <= s.y + s.height + M,
    );
  const joins = (a: SceneEl) => {
    if (a.startBinding && a.endBinding) return true;
    const pts = a.points;
    if (!pts || pts.length < 2) return false;
    const [sx, sy] = pts[0]!;
    const [ex, ey] = pts[pts.length - 1]!;
    const from = hit(a.x + sx, a.y + sy);
    const to = hit(a.x + ex, a.y + ey);
    return from >= 0 && to >= 0 && from !== to;
  };
  if (live.some((e) => e.type === 'arrow' && joins(e))) out.push('arrow');
  return out;
}
