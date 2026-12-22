import { describe, expect, it } from 'vitest';
import { checklistDone, stepsInScene } from '../onboarding/store';

const box = (x: number, extra = {}) => ({
  type: 'rectangle',
  x,
  y: 0,
  width: 100,
  height: 60,
  ...extra,
});
const arrow = (x0: number, x1: number, extra = {}) => ({
  type: 'arrow',
  x: x0,
  y: 30,
  width: x1 - x0,
  height: 0,
  points: [
    [0, 0],
    [x1 - x0, 0],
  ] as [number, number][],
  ...extra,
});

describe('first-flow checklist', () => {
  it('is done only when every step is', () => {
    const done = { box: true, arrow: true, flip: true, summary: true };
    expect(checklistDone({ done })).toBe(true);
    expect(checklistDone({ done: { ...done, flip: false } })).toBe(false);
  });

  it('ticks the box for any shape', () => {
    expect(stepsInScene([box(0)])).toEqual(['box']);
    expect(stepsInScene([box(0, { isDeleted: true })])).toEqual([]);
  });

  it('ticks the arrow when it joins two different shapes', () => {
    expect(stepsInScene([box(0), box(300), arrow(50, 350)])).toEqual(['box', 'arrow']);
  });

  it('does not tick an arrow into empty space or within one shape', () => {
    expect(stepsInScene([box(0), box(300), arrow(50, 200)])).toEqual(['box']);
    expect(stepsInScene([box(0), arrow(10, 90)])).toEqual(['box']);
  });

  it('trusts Excalidraw bindings', () => {
    expect(stepsInScene([box(0), arrow(500, 900, { startBinding: {}, endBinding: {} })])).toEqual([
      'box',
      'arrow',
    ]);
  });
});
