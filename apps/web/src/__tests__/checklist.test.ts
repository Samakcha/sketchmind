import { describe, expect, it } from 'vitest';
import { selectionToGraph } from '@sketchmind/shared';
import {
  checklistsForAI,
  parseChecklist,
  strikesFor,
  taskBoxAt,
  toggleTask,
  type TaskData,
} from '../canvas/checklistModel';
import { fileName, stripRefs } from '../canvas/text';

const part = (id: string, p: TaskData['part'], group = 'g', done = false) => ({
  id,
  type: p === 'text' ? 'text' : p === 'box' ? 'rectangle' : 'line',
  x: p === 'text' ? 34 : 0,
  y: 0,
  width: p === 'text' ? 200 : 20,
  height: 20,
  groupIds: [group],
  ...(p === 'text' ? { text: 'Build login', originalText: 'Build login' } : {}),
  customData: { smTask: { row: 'r1', part: p, done } },
});
const row = (prefix = '', group = 'g', done = false) => [
  part(`${prefix}text`, 'text', group, done),
  part(`${prefix}box`, 'box', group, done),
  part(`${prefix}tick`, 'tick', group, done),
];
const shape = { id: 's', type: 'rectangle', x: 0, y: 500, width: 100, height: 50 };

describe('parseChecklist', () => {
  it('reads headings, tasks and open questions, without refs or bold', () => {
    const md =
      '## Sign in\n- [ ] Build the **login** form [n2]\n- [x] Pick a name [n3, n4]\n\n## Empty\n## To decide\n- Forgot password? [n9]';
    expect(parseChecklist(md)).toEqual([
      { kind: 'heading', text: 'Sign in' },
      { kind: 'task', text: 'Build the login form', done: false },
      { kind: 'task', text: 'Pick a name', done: true },
      { kind: 'heading', text: 'To decide' },
      { kind: 'note', text: 'Forgot password?' },
    ]);
  });
});

describe('ticking', () => {
  it('finds the box under the pointer, but not the text beside it', () => {
    expect(taskBoxAt(row(), 10, 10)?.id).toBe('box');
    expect(taskBoxAt(row(), 60, 10)).toBeNull();
  });

  it('follows a rotated box', () => {
    const wide = { ...part('box', 'box'), width: 100, angle: Math.PI / 2 };
    expect(taskBoxAt([wide], 50, 55)?.id).toBe('box');
    expect(taskBoxAt([wide], 5, 10)).toBeNull();
  });

  it('shows the tick, fades the text, and goes back again', () => {
    const on = toggleTask(row(), row()[1]!);
    expect(on.get('tick')?.opacity).toBe(100);
    expect(on.get('text')?.opacity).toBe(50);
    expect(on.get('box')?.customData.smTask).toMatchObject({ done: true });
    const ticked = row('', 'g', true);
    const off = toggleTask(ticked, ticked[1]!);
    expect(off.get('tick')?.opacity).toBe(0);
    expect(off.get('text')?.opacity).toBe(100);
  });

  it('leaves a copy of the list alone', () => {
    const els = [...row(), ...row('copy-', 'g2')];
    expect([...toggleTask(els, els[1]!).keys()]).toEqual(['text', 'box', 'tick']);
  });
});

describe('strikesFor', () => {
  const text = { x: 10, y: 0, width: 100, height: 40 };
  const ends = (progress: number) =>
    strikesFor(text, [100, 50], [1, 2], progress).map((s) => s.points.at(-1)![0]);

  it('crosses out one line after the other, a little past the words', () => {
    expect(ends(0)).toEqual([0, 0]);
    const [first, second] = ends(0.5);
    expect(first).toBeGreaterThan(50);
    expect(second).toBe(0);
    const all = strikesFor(text, [100, 50], [1, 2], 1);
    for (const [i, width] of [100, 50].entries()) {
      const s = all[i]!;
      expect(s.x).toBeLessThan(10);
      expect(s.x + s.points.at(-1)![0]).toBeGreaterThan(10 + width);
    }
  });

  it('wobbles, but stays on its own line of text', () => {
    for (let seed = 0; seed < 200; seed++) {
      const [s] = strikesFor(text, [100, 50], [seed, seed], 1);
      const ys = s!.points.map((p) => s!.y + p[1]);
      expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.5);
      expect(Math.min(...ys)).toBeGreaterThan(4);
      expect(Math.max(...ys)).toBeLessThan(18);
    }
  });

  it('keeps its shape while it is drawn', () => {
    const [half] = strikesFor(text, [100], [7], 0.6);
    const [full] = strikesFor(text, [100], [7], 1);
    expect(half!.points.slice(0, 2)).toEqual(full!.points.slice(0, 2));
  });

  it('turns with the text', () => {
    const line = { ...text, height: 20 };
    const centre = (angle: number) => {
      const s = strikesFor({ ...line, angle }, [100], [3], 1)[0]!;
      const ys = s.points.map((p) => p[1]);
      return [
        s.x + s.points.at(-1)![0] / 2 - 60,
        s.y + (Math.min(...ys) + Math.max(...ys)) / 2 - 10,
      ] as const;
    };
    const [x, y] = centre(0);
    const [tx, ty] = centre(Math.PI / 2);
    expect(tx).toBeCloseTo(-y);
    expect(ty).toBeCloseTo(x);
  });
});

describe('checklistsForAI', () => {
  it('shows tasks as notes with their state, without boxes and ticks', () => {
    const g = selectionToGraph(checklistsForAI(row('', 'g', true), new Set(), false), new Set());
    expect(g.nodes.map((n) => n.label)).toEqual(['[x] Build login']);
  });

  it('leaves lists out when asked, unless nothing else is in scope', () => {
    const els = [shape, ...row()];
    expect(checklistsForAI(els, new Set(), true).map((e) => e.id)).toEqual(['s']);
    expect(checklistsForAI(els, new Set(['text', 'box']), true).map((e) => e.id)).toEqual([
      's',
      'text',
    ]);
  });
});

describe('text helpers', () => {
  it('strips every kind of shape reference but keeps links and checkboxes', () => {
    expect(stripRefs('- [ ] Do it [n1][n2], then [a3, g1] [n4](https://x.y)')).toBe(
      '- [ ] Do it, then [n4](https://x.y)',
    );
  });

  it('makes safe file names', () => {
    expect(fileName('Sample: Login / flow?', 'md')).toBe('Sample Login flow.md');
    expect(fileName(' .. ', 'md')).toBe('board.md');
  });
});
