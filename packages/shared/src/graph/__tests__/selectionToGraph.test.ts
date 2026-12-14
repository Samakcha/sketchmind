import { describe, expect, it } from 'vitest';
import { selectionToGraph } from '../selectionToGraph';
import { graphToText } from '../graphToText';
import { board } from './fixtures';

const labels = (g: ReturnType<typeof selectionToGraph>) => g.nodes.map((n) => n.label);
const edgeLabels = (g: ReturnType<typeof selectionToGraph>) =>
  g.edges.map((e) => {
    const from = g.nodes.find((n) => n.shortId === e.from)!.label;
    const to = g.nodes.find((n) => n.shortId === e.to)!.label;
    return `${from}->${to}${e.label ? `(${e.label})` : ''}`;
  });

describe('selectionToGraph', () => {
  it('handles an empty board and an empty selection', () => {
    const g = selectionToGraph([], new Set());
    expect(g.nodes).toEqual([]);
    expect(g.edges).toEqual([]);
    expect(g.wholeBoard).toBe(true);
    expect(graphToText(g)).toContain('(none)');
  });

  it('uses the whole board when nothing is selected', () => {
    const b = board();
    b.shape('rectangle', 0, 0, 'A');
    b.shape('rectangle', 0, 200, 'B');
    const g = selectionToGraph(b.elements, new Set());
    expect(g.wholeBoard).toBe(true);
    expect(labels(g)).toEqual(['A', 'B']);
  });

  it('turns a simple linear flow into ordered nodes and edges', () => {
    const b = board();
    const s = b.shape('ellipse', 0, 0, 'Start');
    const p = b.shape('rectangle', 0, 120, 'Enter email');
    const e = b.shape('ellipse', 0, 240, 'End');
    b.arrow(s, p);
    b.arrow(p, e);
    const g = selectionToGraph(b.elements, new Set());
    expect(g.nodes.map((n) => [n.shortId, n.kind, n.label])).toEqual([
      ['n1', 'start_end', 'Start'],
      ['n2', 'process', 'Enter email'],
      ['n3', 'start_end', 'End'],
    ]);
    expect(g.edges).toEqual([
      { from: 'n1', to: 'n2' },
      { from: 'n2', to: 'n3' },
    ]);
    expect(g.orphans).toEqual([]);
    expect(g.refs.n2).toBe(p.id);
    expect(graphToText(g)).toContain('n1 -> n2');
  });

  it('treats diamonds as decisions and keeps yes/no arrow labels', () => {
    const b = board();
    const d = b.shape('diamond', 100, 0, 'Logged in?');
    const yes = b.shape('rectangle', 0, 150, 'Dashboard');
    const no = b.shape('rectangle', 200, 150, 'Login page');
    b.arrow(d, yes, 'yes');
    b.arrow(d, no, 'no');
    const g = selectionToGraph(b.elements, new Set());
    expect(g.nodes.find((n) => n.label === 'Logged in?')!.kind).toBe('decision');
    expect(edgeLabels(g).sort()).toEqual([
      'Logged in?->Dashboard(yes)',
      'Logged in?->Login page(no)',
    ]);
    expect(graphToText(g)).toMatch(/n\d -> n\d \(yes\)/);
    // Arrow label texts are not nodes.
    expect(labels(g)).not.toContain('yes');
  });

  it('represents a loop as a cycle of edges', () => {
    const b = board();
    const a = b.shape('rectangle', 0, 0, 'Try');
    const d = b.shape('diamond', 0, 120, 'Worked?');
    const done = b.shape('ellipse', 0, 240, 'Done');
    b.arrow(a, d);
    b.arrow(d, a, 'no');
    b.arrow(d, done, 'yes');
    const g = selectionToGraph(b.elements, new Set());
    expect(edgeLabels(g)).toEqual(
      expect.arrayContaining(['Try->Worked?', 'Worked?->Try(no)', 'Worked?->Done(yes)']),
    );
  });

  it('reports dangling arrows and which end is loose', () => {
    const b = board();
    const a = b.shape('rectangle', 0, 0, 'A');
    b.arrow(a, null, 'next');
    b.arrow(null, a);
    b.arrow(null, null);
    const g = selectionToGraph(b.elements, new Set());
    expect(g.edges).toEqual([]);
    expect(g.dangling.map((d) => d.end).sort()).toEqual(['both', 'end', 'start']);
    expect(g.dangling.find((d) => d.end === 'end')).toMatchObject({
      label: 'next',
      attachedTo: 'n1',
    });
    for (const d of g.dangling) expect(g.refs[d.arrowShortId]).toBeDefined();
    // Attached to an arrow, so not an orphan.
    expect(g.orphans).toEqual([]);
  });

  it('merges bound text into the shape label and pulls it in when only the shape is selected', () => {
    const b = board();
    const s = b.shape('rectangle', 0, 0, 'Charge card');
    const g = selectionToGraph(b.elements, new Set([s.id]));
    expect(g.nodes).toHaveLength(1);
    expect(g.nodes[0]!.label).toBe('Charge card');
  });

  it('pulls in the container when only its text is selected', () => {
    const b = board();
    b.shape('rectangle', 0, 0, 'Charge card');
    const textId = b.elements.find((e) => e.type === 'text')!.id;
    const g = selectionToGraph(b.elements, new Set([textId]));
    expect(labels(g)).toEqual(['Charge card']);
  });

  it('includes arrows between selected shapes and their labels, but not arrows to unselected shapes', () => {
    const b = board();
    const a = b.shape('rectangle', 0, 0, 'A');
    const c = b.shape('rectangle', 0, 120, 'B');
    const outside = b.shape('rectangle', 0, 240, 'C');
    b.arrow(a, c, 'go');
    b.arrow(c, outside);
    const g = selectionToGraph(b.elements, new Set([a.id, c.id]));
    expect(labels(g)).toEqual(['A', 'B']);
    expect(edgeLabels(g)).toEqual(['A->B(go)']);
    expect(g.dangling).toEqual([]);
  });

  it('a selected arrow pulls in the shapes it connects', () => {
    const b = board();
    const a = b.shape('rectangle', 0, 0, 'A');
    const c = b.shape('rectangle', 0, 120, 'B');
    const arr = b.arrow(a, c);
    const g = selectionToGraph(b.elements, new Set([arr.id]));
    expect(edgeLabels(g)).toEqual(['A->B']);
  });

  it('respects arrowheads: start-only reverses, both directions add two edges', () => {
    const b = board();
    const a = b.shape('rectangle', 0, 0, 'A');
    const c = b.shape('rectangle', 0, 120, 'B');
    b.arrow(a, c, undefined, { startArrowhead: 'arrow', endArrowhead: null });
    const g1 = selectionToGraph(b.elements, new Set());
    expect(edgeLabels(g1)).toEqual(['B->A']);
    b.elements[b.elements.length - 1]!.endArrowhead = 'arrow';
    const g2 = selectionToGraph(b.elements, new Set());
    expect(edgeLabels(g2).sort()).toEqual(['A->B', 'B->A']);
  });

  it('turns groups into clusters', () => {
    const b = board();
    b.shape('rectangle', 0, 0, 'A', { groupIds: ['inner', 'outer'] });
    b.shape('rectangle', 200, 0, 'B', { groupIds: ['outer'] });
    b.shape('rectangle', 400, 0, 'C');
    const g = selectionToGraph(b.elements, new Set());
    expect(g.groups).toHaveLength(1);
    expect(g.groups[0]!.memberIds).toEqual(['n1', 'n2']);
    expect(g.nodes[2]!.groupId).toBeUndefined();
    expect(g.refs[g.groups[0]!.id]).toBe('outer');
  });

  it('turns frames into titled sections and selecting a frame includes its children', () => {
    const b = board();
    const f = b.frame(-20, -20, 500, 200, 'Checkout');
    b.shape('rectangle', 0, 0, 'Cart', { frameId: f.id });
    b.shape('rectangle', 200, 0, 'Pay', { frameId: f.id });
    b.shape('rectangle', 0, 600, 'Elsewhere');
    const g = selectionToGraph(b.elements, new Set([f.id]));
    expect(labels(g)).toEqual(['Cart', 'Pay']);
    expect(g.groups).toEqual([{ id: 'g1', title: 'Checkout', memberIds: ['n1', 'n2'] }]);
    expect(graphToText(g)).toContain('g1 "Checkout": n1, n2');
  });

  it('keeps standalone notes as note nodes in reading order', () => {
    const b = board();
    b.text(300, 0, 'Second');
    b.text(0, 0, 'First');
    b.text(0, 200, 'Third');
    const g = selectionToGraph(b.elements, new Set());
    expect(g.nodes.map((n) => [n.kind, n.label])).toEqual([
      ['note', 'First'],
      ['note', 'Second'],
      ['note', 'Third'],
    ]);
    expect(g.readingOrder).toEqual(['n1', 'n2', 'n3']);
    expect(graphToText(g)).toContain('READING ORDER');
  });

  it('attaches a nearby standalone text to a shape as its caption', () => {
    const b = board();
    b.shape('rectangle', 0, 0, 'API');
    b.text(10, 70, 'Node.js');
    b.text(600, 600, 'Far away note');
    const g = selectionToGraph(b.elements, new Set());
    expect(labels(g)).toEqual(['API (caption: Node.js)', 'Far away note']);
  });

  it('ignores deleted elements and plain lines, and marks freehand as sketches', () => {
    const b = board();
    const a = b.shape('rectangle', 0, 0, 'Live');
    b.shape('rectangle', 0, 200, 'Gone', { isDeleted: true });
    b.elements.push({ id: 'line1', type: 'line', x: 0, y: 100, width: 300, height: 0 });
    b.elements.push({ id: 'fd1', type: 'freedraw', x: 500, y: 0, width: 50, height: 50 });
    const g = selectionToGraph(b.elements, new Set());
    expect(g.nodes.map((n) => [n.kind, n.label])).toEqual([
      ['process', 'Live'],
      ['sketch', ''],
    ]);
    expect(g.refs.n1).toBe(a.id);
  });

  it('caps very large selections', () => {
    const b = board();
    for (let i = 0; i < 20; i++) b.shape('rectangle', 0, i * 100, `S${i}`);
    const g = selectionToGraph(b.elements, new Set(), { maxNodes: 5 });
    expect(g.nodes).toHaveLength(5);
    expect(g.truncated).toBe(true);
  });

  it('never leaks coordinates or styles into the text rendering', () => {
    const b = board();
    const a = b.shape('rectangle', 123, 456, 'A');
    const c = b.shape('rectangle', 123, 656, 'B');
    b.arrow(a, c);
    const text = graphToText(selectionToGraph(b.elements, new Set()));
    expect(text).not.toMatch(/123|456|656/);
    expect(text).not.toContain(a.id);
  });
});
