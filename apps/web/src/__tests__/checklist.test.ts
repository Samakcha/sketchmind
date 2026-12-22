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

  it('crosses out one line after the other', () => {
    expect(strikesFor(text, [100, 50], 0).map((s) => s.width)).toEqual([0, 0]);
    expect(strikesFor(text, [100, 50], 0.5).map((s) => s.width)).toEqual([75, 0]);
    const all = strikesFor(text, [100, 50], 1);
    expect(all.map((s) => s.width)).toEqual([100, 50]);
    expect(all.map((s) => s.x)).toEqual([10, 10]);
    expect(all.map((s) => s.y)).toEqual([11, 31]);
  });

  it('turns with the text', () => {
    const [s] = strikesFor({ ...text, height: 20, angle: Math.PI / 2 }, [100], 1);
    expect(s!.x + s!.width / 2).toBeCloseTo(59);
    expect(s!.y).toBeCloseTo(10);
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
