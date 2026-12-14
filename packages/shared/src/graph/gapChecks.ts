import type { Issue } from '../schemas';
import type { BoardGraph, GraphNode } from './types';

const END_LABEL = /\b(end|done|finish(ed)?|stop|exit|complete(d)?|success|logout|log out|close)\b/i;
const FLOW_KINDS = new Set(['process', 'decision', 'start_end']);

const name = (n: GraphNode) => (n.label ? `'${n.label}'` : n.shortId);

/**
 * Structural problems we can find without AI. Fast, free, and shown first;
 * the AI then adds meaning-based issues on top.
 */
export function cheapGapChecks(graph: BoardGraph): Issue[] {
  const issues: Issue[] = [];
  const byId = new Map(graph.nodes.map((n) => [n.shortId, n]));
  const out = new Map<string, { to: string; label?: string }[]>();
  const incoming = new Map<string, number>();
  for (const n of graph.nodes) out.set(n.shortId, []);
  for (const e of graph.edges) {
    out.get(e.from)?.push({ to: e.to, ...(e.label ? { label: e.label } : {}) });
    incoming.set(e.to, (incoming.get(e.to) ?? 0) + 1);
  }
  const isFlow = graph.edges.length > 0;

  for (const d of graph.dangling) {
    const where = d.end === 'both' ? 'is not connected at either end' : `has a loose ${d.end} end`;
    issues.push({
      source: 'check',
      type: 'dangling_arrow',
      severity: 'medium',
      message: `An arrow${d.label ? ` labelled '${d.label}'` : ''} ${where}.`,
      nodeIds: [d.arrowShortId, ...(d.attachedTo ? [d.attachedTo] : [])],
      suggestion: 'Connect the arrow to a shape, or delete it.',
    });
  }

  if (!isFlow) return issues;

  for (const n of graph.nodes) {
    const outs = out.get(n.shortId) ?? [];
    const ins = incoming.get(n.shortId) ?? 0;
    const danglingFromHere = graph.dangling.some((d) => d.attachedTo === n.shortId);

    if (n.kind === 'decision') {
      if (outs.length < 2) {
        issues.push({
          source: 'check',
          type: 'missing_branch',
          severity: 'high',
          message: `The decision ${name(n)} has ${outs.length === 0 ? 'no outgoing paths' : 'only one outgoing path'}.`,
          nodeIds: [n.shortId],
          suggestion: 'Add a path for each possible answer (for example yes and no).',
        });
      } else if (outs.some((o) => !o.label)) {
        issues.push({
          source: 'check',
          type: 'unlabeled_decision',
          severity: 'medium',
          message: `Some paths out of the decision ${name(n)} have no label.`,
          nodeIds: [n.shortId],
          suggestion: 'Label each outgoing arrow with the answer it stands for.',
        });
      }
      continue;
    }

    if (!FLOW_KINDS.has(n.kind)) continue;

    if (ins === 0 && outs.length === 0 && !danglingFromHere) {
      issues.push({
        source: 'check',
        type: 'orphan_node',
        severity: 'low',
        message: `${name(n)} is not connected to the rest of the flow.`,
        nodeIds: [n.shortId],
        suggestion: 'Connect it with an arrow, or move it out of the flow if it is a note.',
      });
      continue;
    }

    if (
      ins > 0 &&
      outs.length === 0 &&
      n.kind !== 'start_end' &&
      !END_LABEL.test(n.label) &&
      !danglingFromHere
    ) {
      issues.push({
        source: 'check',
        type: 'dead_end',
        severity: 'medium',
        message: `The flow stops at ${name(n)}, which is not marked as an end.`,
        nodeIds: [n.shortId],
        suggestion: 'Add the next step, or mark it as an end (for example an oval named End).',
      });
    }
  }

  // Loops with no way out: a cycle (strongly connected component) with no edge leaving it.
  for (const scc of stronglyConnected(
    graph.nodes.map((n) => n.shortId),
    out,
  )) {
    const members = new Set(scc);
    const selfLoop = scc.length === 1 && (out.get(scc[0]!) ?? []).some((o) => o.to === scc[0]);
    if (scc.length < 2 && !selfLoop) continue;
    const exits = scc.some((id) => (out.get(id) ?? []).some((o) => !members.has(o.to)));
    const ends = scc.some((id) => {
      const n = byId.get(id);
      return n && (n.kind === 'start_end' || END_LABEL.test(n.label));
    });
    if (!exits && !ends) {
      issues.push({
        source: 'check',
        type: 'infinite_loop',
        severity: 'high',
        message: `The loop ${scc.map((id) => name(byId.get(id)!)).join(' → ')} has no way out.`,
        nodeIds: scc,
        suggestion: 'Add an exit condition, such as a decision that leaves the loop.',
      });
    }
  }

  return issues;
}

/** Tarjan's algorithm, iterative so big boards can't blow the stack. */
function stronglyConnected(ids: string[], out: Map<string, { to: string }[]>): string[][] {
  let index = 0;
  const idx = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const result: string[][] = [];

  for (const root of ids) {
    if (idx.has(root)) continue;
    const work: { id: string; i: number }[] = [{ id: root, i: 0 }];
    idx.set(root, index);
    low.set(root, index++);
    stack.push(root);
    onStack.add(root);
    while (work.length) {
      const frame = work[work.length - 1]!;
      const edges = out.get(frame.id) ?? [];
      if (frame.i < edges.length) {
        const to = edges[frame.i++]!.to;
        if (!idx.has(to)) {
          idx.set(to, index);
          low.set(to, index++);
          stack.push(to);
          onStack.add(to);
          work.push({ id: to, i: 0 });
        } else if (onStack.has(to)) {
          low.set(frame.id, Math.min(low.get(frame.id)!, idx.get(to)!));
        }
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) low.set(parent.id, Math.min(low.get(parent.id)!, low.get(frame.id)!));
      if (low.get(frame.id) === idx.get(frame.id)) {
        const comp: string[] = [];
        let w: string;
        do {
          w = stack.pop()!;
          onStack.delete(w);
          comp.push(w);
        } while (w !== frame.id);
        result.push(comp.reverse());
      }
    }
  }
  return result;
}

/** Merge AI issues into code-check issues, dropping AI repeats of what checks already found. */
export function mergeIssues(checks: Issue[], ai: Issue[]): Issue[] {
  const key = (i: Issue) => `${i.type}|${[...i.nodeIds].sort().join(',')}`;
  const seen = new Set(checks.map(key));
  return [...checks, ...ai.filter((i) => !seen.has(key(i)))];
}
