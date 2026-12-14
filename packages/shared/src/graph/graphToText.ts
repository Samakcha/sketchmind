import type { BoardGraph } from './types';

const q = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** Plain-text rendering of a graph for prompts. Compact on purpose. */
export function graphToText(graph: BoardGraph): string {
  const lines: string[] = [];
  lines.push(
    `SCOPE: ${graph.wholeBoard ? 'whole board' : 'selection'}${graph.truncated ? ' (truncated: too large, some items left out)' : ''}`,
  );

  lines.push('NODES:');
  if (!graph.nodes.length) lines.push('(none)');
  for (const n of graph.nodes) {
    const label = n.label ? q(n.label) : '(no text)';
    lines.push(`${n.shortId} [${n.kind}] ${label}${n.groupId ? ` in ${n.groupId}` : ''}`);
  }

  if (graph.edges.length) {
    lines.push('EDGES:');
    for (const e of graph.edges)
      lines.push(`${e.from} -> ${e.to}${e.label ? ` (${e.label})` : ''}`);
  }

  if (graph.dangling.length) {
    lines.push('DANGLING ARROWS:');
    for (const d of graph.dangling) {
      const where =
        d.end === 'both'
          ? 'not attached at either end'
          : `${d.end === 'start' ? 'tail' : 'head'} not attached${d.attachedTo ? ` (other end at ${d.attachedTo})` : ''}`;
      lines.push(`${d.arrowShortId}: ${where}${d.label ? ` (${d.label})` : ''}`);
    }
  }

  if (graph.groups.length) {
    lines.push('GROUPS:');
    for (const g of graph.groups) {
      lines.push(`${g.id}${g.title ? ` ${q(g.title)}` : ''}: ${g.memberIds.join(', ')}`);
    }
  }

  if (graph.orphans.length && graph.edges.length) {
    lines.push(`UNCONNECTED NODES: ${graph.orphans.join(', ')}`);
  }

  if (!graph.edges.length && graph.nodes.length > 1) {
    lines.push(`READING ORDER: ${graph.readingOrder.join(', ')}`);
  }

  return lines.join('\n');
}
