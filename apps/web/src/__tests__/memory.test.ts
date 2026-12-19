import { describe, expect, it } from 'vitest';
import type { Memory } from '../boards/db';
import { isDuplicate, pickRelevant } from '../memory/pick';
import { summaryToLine } from '../memory/store';

let t = 0;
const fact = (text: string): Memory => ({
  id: `f${++t}`,
  kind: 'fact',
  text,
  createdAt: t,
  updatedAt: t,
});
const board = (boardId: string, text: string): Memory => ({
  id: `b${++t}`,
  kind: 'board',
  boardId,
  text,
  createdAt: t,
  updatedAt: t,
});

describe('memory', () => {
  it('spots facts it already knows', () => {
    const known = [fact('Sam earns in USD and spends in INR')];
    expect(isDuplicate('sam earns in USD and spends in INR!', known)).toBe(true);
    expect(isDuplicate('Sam earns in USD', known)).toBe(true);
    expect(isDuplicate('Sam lives in Pune', known)).toBe(false);
  });

  it('sends matching board summaries, never the current board, plus recent facts', () => {
    const mems = [
      fact('Prefers short answers'),
      board('b1', 'Board "Roadmap": way into a YC startup paying in dollars'),
      board('b2', 'Board "Groceries": milk, eggs'),
      board('cur', 'Board "Login flow": sign-in steps'),
    ];
    const out = pickRelevant(mems, 'How does my YC roadmap look?', 'cur');
    expect(out).toContain('Board "Roadmap": way into a YC startup paying in dollars');
    expect(out).toContain('Prefers short answers');
    expect(out.some((m) => m.includes('Login flow'))).toBe(false);
    expect(out.some((m) => m.includes('Groceries'))).toBe(false);
  });

  it('caps how many it sends', () => {
    const mems = Array.from({ length: 30 }, (_, i) => fact(`fact number ${i}`));
    expect(pickRelevant(mems, 'anything').length).toBeLessThanOrEqual(12);
  });

  it('stores a board summary as one plain line', () => {
    expect(summaryToLine('- **Has account?** [n3] splits.\n- Login form [n5, n6] checks.')).toBe(
      'Has account? splits; Login form checks.',
    );
  });
});
