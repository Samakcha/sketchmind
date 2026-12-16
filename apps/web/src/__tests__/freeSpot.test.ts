import { describe, expect, it } from 'vitest';
import { findFreeSpot } from '../canvas/freeSpot';

const size = { width: 100, height: 40 };

describe('findFreeSpot', () => {
  it('keeps the preferred spot when it is empty', () => {
    expect(findFreeSpot([{ x: 0, y: 0, width: 50, height: 50 }], size, { x: 200, y: 0 })).toEqual({
      x: 200,
      y: 0,
    });
  });

  it('slides down past a shape in the way', () => {
    const taken = [{ x: 180, y: -10, width: 150, height: 60 }];
    const spot = findFreeSpot(taken, size, { x: 200, y: 0 });
    expect(spot.x).toBe(200);
    expect(spot.y).toBeGreaterThanOrEqual(-10 + 60 + 24);
  });

  it('moves to the right of everything when the column is full', () => {
    const taken = [{ x: 150, y: -100, width: 200, height: 5000 }];
    const spot = findFreeSpot(taken, size, { x: 200, y: 0 });
    expect(spot.x).toBeGreaterThanOrEqual(350);
  });
});
