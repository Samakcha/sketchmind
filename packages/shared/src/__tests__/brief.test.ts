import { describe, expect, it } from 'vitest';
import { parseBrief } from '../schemas';

describe('parseBrief', () => {
  it('keeps the bullets and reports no overflow', () => {
    expect(parseBrief('- One\n- Two\n')).toEqual({ text: '- One\n- Two', more: false });
  });

  it('removes the MORE marker and reports overflow', () => {
    expect(parseBrief('- a\n- b\n- c\n- d\n- e\n- f\nMORE')).toEqual({
      text: '- a\n- b\n- c\n- d\n- e\n- f',
      more: true,
    });
  });

  it('tolerates formatting around the marker', () => {
    expect(parseBrief('- a\n**MORE**\n').more).toBe(true);
  });

  it('hides a half-written marker while streaming', () => {
    expect(parseBrief('- a\n- b\nMO')).toEqual({ text: '- a\n- b', more: false });
  });

  it('does not eat a real bullet', () => {
    expect(parseBrief('- More testing needed')).toEqual({
      text: '- More testing needed',
      more: false,
    });
  });
});
