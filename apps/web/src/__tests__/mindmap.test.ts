import { describe, expect, it } from 'vitest';
import { SharedMindMapSchema } from '@sketchmind/shared';
import { layoutMindMap } from '../canvas/mindMapLayout';

const map = SharedMindMapSchema.parse({
  title: 'Photosynthesis',
  center: 'Photosynthesis',
  branches: [
    { label: 'Inputs', topics: [{ label: 'Sunlight', details: ['Absorbed'] }, { label: 'Water' }] },
    { label: 'Light reactions', topics: [{ label: 'Water split' }, { label: 'ATP' }] },
    { label: 'Calvin cycle', topics: [{ label: 'Rubisco' }] },
    { label: 'Outputs', topics: [{ label: 'Glucose' }, { label: 'Oxygen' }] },
  ],
});
// A fixed text size per label keeps the layout predictable.
const measure = (labels: unknown[]) => labels.map(() => ({ w: 80, h: 20 }));

describe('layoutMindMap', () => {
  const { root, nodes } = layoutMindMap(map, measure);

  it('puts the centre in the middle and branches on both sides', () => {
    expect(root.x + root.w / 2).toBeCloseTo(0);
    const sides = root.children.map((b) => b.side);
    expect(sides).toContain(1);
    expect(sides).toContain(-1);
    for (const b of root.children) {
      if (b.side === 1) expect(b.x).toBeGreaterThan(root.x + root.w);
      else expect(b.x + b.w).toBeLessThan(root.x);
    }
  });

  it('fans each level further out from the centre', () => {
    for (const n of nodes)
      for (const c of n.children) {
        if (c.side === 1) expect(c.x).toBeGreaterThan(n.x + n.w);
        else expect(c.x + c.w).toBeLessThan(n.x);
      }
  });

  it('never overlaps two labels', () => {
    for (const a of nodes)
      for (const b of nodes) {
        if (a === b) continue;
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart, `${a.label} / ${b.label}`).toBe(true);
      }
  });
});
