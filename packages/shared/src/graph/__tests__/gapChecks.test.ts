import { describe, expect, it } from 'vitest';
import { cheapGapChecks, mergeIssues } from '../gapChecks';
import { selectionToGraph } from '../selectionToGraph';
import { board } from './fixtures';
import type { Issue } from '../../schemas';

const types = (issues: Issue[]) => issues.map((i) => i.type).sort();

describe('cheapGapChecks', () => {
  it('finds nothing wrong in a clean flow', () => {
    const b = board();
    const s = b.shape('ellipse', 0, 0, 'Start');
    const d = b.shape('diamond', 0, 120, 'Valid?');
    const ok = b.shape('ellipse', 0, 240, 'Done');
    const fix = b.shape('rectangle', 200, 120, 'Fix input');
    b.arrow(s, d);
    b.arrow(d, ok, 'yes');
    b.arrow(d, fix, 'no');
    b.arrow(fix, d);
    expect(cheapGapChecks(selectionToGraph(b.elements, new Set()))).toEqual([]);
  });

  it('flags a decision with a missing branch', () => {
    const b = board();
    const s = b.shape('ellipse', 0, 0, 'Start');
    const d = b.shape('diamond', 0, 120, 'Payment OK?');
    const e = b.shape('ellipse', 0, 240, 'End');
    b.arrow(s, d);
    b.arrow(d, e, 'yes');
    const issues = cheapGapChecks(selectionToGraph(b.elements, new Set()));
    expect(types(issues)).toEqual(['missing_branch']);
    expect(issues[0]!.message).toContain('Payment OK?');
    expect(issues[0]!.nodeIds).toEqual(['n2']);
  });

  it('flags unlabeled decision edges', () => {
    const b = board();
    const d = b.shape('diamond', 100, 0, 'OK?');
    b.arrow(d, b.shape('ellipse', 0, 150, 'End A'));
    b.arrow(d, b.shape('ellipse', 200, 150, 'End B'), 'no');
    expect(types(cheapGapChecks(selectionToGraph(b.elements, new Set())))).toEqual([
      'unlabeled_decision',
    ]);
  });

  it('flags dangling arrows, orphans and dead ends', () => {
    const b = board();
    const s = b.shape('ellipse', 0, 0, 'Start');
    const p = b.shape('rectangle', 0, 120, 'Send email');
    b.arrow(s, p);
    b.shape('rectangle', 400, 0, 'Lonely step');
    b.arrow(null, null);
    expect(types(cheapGapChecks(selectionToGraph(b.elements, new Set())))).toEqual([
      'dangling_arrow',
      'dead_end',
      'orphan_node',
    ]);
  });

  it('does not call an end-like label a dead end', () => {
    const b = board();
    b.arrow(b.shape('ellipse', 0, 0, 'Start'), b.shape('rectangle', 0, 120, 'Order complete'));
    expect(cheapGapChecks(selectionToGraph(b.elements, new Set()))).toEqual([]);
  });

  it('flags a loop with no way out', () => {
    const b = board();
    const s = b.shape('ellipse', 0, 0, 'Start');
    const a = b.shape('rectangle', 0, 120, 'Retry');
    const c = b.shape('rectangle', 0, 240, 'Wait');
    b.arrow(s, a);
    b.arrow(a, c);
    b.arrow(c, a);
    const issues = cheapGapChecks(selectionToGraph(b.elements, new Set()));
    expect(types(issues)).toEqual(['infinite_loop']);
    expect(issues[0]!.nodeIds.sort()).toEqual(['n2', 'n3']);
  });

  it('stays quiet about loose notes boards (no arrows)', () => {
    const b = board();
    b.text(0, 0, 'Photosynthesis');
    b.text(0, 100, 'Needs light');
    b.shape('rectangle', 300, 0, 'Chlorophyll');
    expect(cheapGapChecks(selectionToGraph(b.elements, new Set()))).toEqual([]);
  });
});

describe('mergeIssues', () => {
  it('drops AI issues that repeat a code check', () => {
    const check: Issue = {
      source: 'check',
      type: 'missing_branch',
      severity: 'high',
      message: 'a',
      nodeIds: ['n2'],
    };
    const dupe: Issue = { ...check, source: 'ai', message: 'same thing' };
    const fresh: Issue = {
      source: 'ai',
      type: 'unclear_label',
      severity: 'low',
      message: 'b',
      nodeIds: ['n1'],
    };
    expect(mergeIssues([check], [dupe, fresh])).toEqual([check, fresh]);
  });
});
