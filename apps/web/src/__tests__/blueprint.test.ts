import { describe, expect, it } from 'vitest';
import { keepOnTheme, PENS, snapToPen } from '../theme/blueprint';

describe('snapToPen', () => {
  it('keeps colours that are already allowed', () => {
    expect(snapToPen(PENS.white.hex, 'blue')).toBe(PENS.white.hex);
    expect(snapToPen(PENS.black.hex, 'blue')).toBe(PENS.black.hex);
    expect(snapToPen(PENS.blue.hex, 'black')).toBe(PENS.blue.hex);
  });

  it('maps dark colours to the dark pen of each theme', () => {
    expect(snapToPen('#1e1e1e', 'blue')).toBe(PENS.black.hex);
    expect(snapToPen('#1e1e1e', 'black')).toBe(PENS.blue.hex);
    // Switching themes swaps black and blue pens.
    expect(snapToPen(PENS.black.hex, 'black')).toBe(PENS.blue.hex);
    expect(snapToPen(PENS.blue.hex, 'blue')).toBe(PENS.black.hex);
  });

  it('maps light colours to white', () => {
    expect(snapToPen('#ffec99', 'blue')).toBe(PENS.white.hex);
    expect(snapToPen('#fff', 'black')).toBe(PENS.white.hex);
  });

  it('leaves transparent alone', () => {
    expect(snapToPen('transparent', 'blue')).toBe('transparent');
  });

  it('keeps the shared orange pen on both boards', () => {
    expect(snapToPen(PENS.orange.hex, 'blue')).toBe(PENS.orange.hex);
    expect(snapToPen(PENS.orange.hex, 'black')).toBe(PENS.orange.hex);
  });
});

describe('keepOnTheme', () => {
  it('leaves any non-pen colour on shapes alone', () => {
    expect(keepOnTheme('#e03131', 'blue')).toBe('#e03131');
    expect(keepOnTheme('#e03131', 'black')).toBe('#e03131');
  });

  it('swaps the pen colours that do not belong on the board', () => {
    expect(keepOnTheme(PENS.black.hex, 'black')).toBe(PENS.blue.hex);
    expect(keepOnTheme(PENS.blue.hex, 'blue')).toBe(PENS.black.hex);
    expect(keepOnTheme(PENS.orange.hex, 'black')).toBe(PENS.orange.hex);
  });
});
