import type {
  BoardGraph,
  DanglingArrow,
  GraphEdge,
  GraphGroup,
  GraphNode,
  NodeKind,
  SceneElement,
} from './types';

export interface SelectionToGraphOptions {
  /** Max nodes kept; the rest are dropped and `truncated` is set. */
  maxNodes?: number;
  /** Max characters kept per label. */
  maxLabelLength?: number;
  /** A standalone text this close (in scene px) to a shape is treated as its caption. */
  captionDistance?: number;
}

const DEFAULTS: Required<SelectionToGraphOptions> = {
  maxNodes: 300,
  maxLabelLength: 300,
  captionDistance: 24,
};

const SHAPE_TYPES = new Set([
  'rectangle',
  'ellipse',
  'diamond',
  'image',
  'freedraw',
  'embeddable',
  'iframe',
]);
const FRAME_TYPES = new Set(['frame', 'magicframe']);
const END_WORDS = /^(start|begin|end|stop|finish|done|exit)\b/i;

interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const boxOf = (el: SceneElement): Box => {
  const x1 = Math.min(el.x, el.x + el.width);
  const y1 = Math.min(el.y, el.y + el.height);
  return { x1, y1, x2: x1 + Math.abs(el.width), y2: y1 + Math.abs(el.height) };
};

/** Gap between two boxes (0 when they overlap). */
const boxGap = (a: Box, b: Box): number => {
  const dx = Math.max(0, a.x1 - b.x2, b.x1 - a.x2);
  const dy = Math.max(0, a.y1 - b.y2, b.y1 - a.y2);
  return Math.hypot(dx, dy);
};

const cleanText = (s: string | undefined, max: number): string => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

const textOf = (el: SceneElement): string => el.originalText ?? el.text ?? '';

/**
 * Elements that take part in the selection: the selected ones plus everything
 * needed to make sense of them (bound text, labels, arrows between selected
 * shapes, the ends of selected arrows, the children of selected frames).
 */
function expandSelection(live: Map<string, SceneElement>, selectedIds: Set<string>): Set<string> {
  const scope = new Set<string>();
  for (const id of selectedIds) if (live.has(id)) scope.add(id);

  let changed = true;
  while (changed) {
    changed = false;
    const add = (id: string | null | undefined) => {
      if (id && live.has(id) && !scope.has(id)) {
        scope.add(id);
        changed = true;
      }
    };
    for (const el of live.values()) {
      // Bound text of an included container or arrow.
      if (el.type === 'text' && el.containerId && scope.has(el.containerId)) add(el.id);
      // A selected bound text pulls in its container.
      if (scope.has(el.id) && el.type === 'text' && el.containerId) add(el.containerId);
      // Children of a selected frame.
      if (el.frameId && scope.has(el.frameId)) add(el.id);
      if (el.type === 'arrow') {
        const s = el.startBinding?.elementId;
        const e = el.endBinding?.elementId;
        // A selected arrow pulls in what it connects.
        if (scope.has(el.id)) {
          add(s);
          add(e);
        }
        // An arrow whose two ends are both in scope is part of the selection.
        if (s && e && scope.has(s) && scope.has(e)) add(el.id);
      }
    }
  }
  return scope;
}

function kindFor(el: SceneElement, label: string): NodeKind {
  switch (el.type) {
    case 'diamond':
      return 'decision';
    case 'ellipse':
      return 'start_end';
    case 'image':
      return 'image';
    case 'freedraw':
      return 'sketch';
    case 'text':
      return 'note';
    case 'frame':
    case 'magicframe':
      return 'frame';
    default:
      return END_WORDS.test(label) && label.split(' ').length <= 3 ? 'start_end' : 'process';
  }
}

/** Sort ids top-to-bottom, then left-to-right, banding items into rows. */
function readingSort<T extends { box: Box }>(items: T[]): T[] {
  const byTop = [...items].sort((a, b) => a.box.y1 - b.box.y1 || a.box.x1 - b.box.x1);
  const rows: T[][] = [];
  let row: T[] = [];
  let rowBottom = -Infinity;
  let rowTop = -Infinity;
  for (const it of byTop) {
    const h = it.box.y2 - it.box.y1;
    // Same row if its top is above the middle of the current row.
    if (row.length && it.box.y1 < rowTop + Math.max(10, (rowBottom - rowTop) / 2, h / 2)) {
      row.push(it);
      rowBottom = Math.max(rowBottom, it.box.y2);
    } else {
      if (row.length) rows.push(row);
      row = [it];
      rowTop = it.box.y1;
      rowBottom = it.box.y2;
    }
  }
  if (row.length) rows.push(row);
  return rows.flatMap((r) => r.sort((a, b) => a.box.x1 - b.box.x1));
}

/**
 * Turn an Excalidraw selection into a compact graph the AI can reason about.
 * An empty selection means the whole board.
 */
export function selectionToGraph(
  elements: readonly SceneElement[],
  selectedIds: Set<string>,
  options: SelectionToGraphOptions = {},
): BoardGraph {
  const opts = { ...DEFAULTS, ...options };
  const live = new Map<string, SceneElement>();
  for (const el of elements) if (!el.isDeleted) live.set(el.id, el);

  const wholeBoard = ![...selectedIds].some((id) => live.has(id));
  const scope = wholeBoard ? new Set(live.keys()) : expandSelection(live, selectedIds);
  const inScope = [...scope].map((id) => live.get(id)!).filter(Boolean);

  // Text bound to a container (shape or arrow) becomes that container's label.
  const boundLabel = new Map<string, string>();
  for (const el of inScope) {
    if (el.type === 'text' && el.containerId && live.has(el.containerId)) {
      const prev = boundLabel.get(el.containerId);
      const t = textOf(el);
      boundLabel.set(el.containerId, prev ? `${prev} ${t}` : t);
    }
  }

  // Candidate nodes: shapes, frames bound by arrows, and standalone text.
  const shapes = inScope.filter((el) => SHAPE_TYPES.has(el.type));
  const frames = inScope.filter((el) => FRAME_TYPES.has(el.type));
  const arrows = inScope.filter((el) => el.type === 'arrow');
  const arrowTargets = new Set<string>();
  for (const a of arrows) {
    if (a.startBinding?.elementId) arrowTargets.add(a.startBinding.elementId);
    if (a.endBinding?.elementId) arrowTargets.add(a.endBinding.elementId);
  }
  // Text whose container was deleted is leftover too, so only truly free text counts.
  const standaloneText = inScope.filter((el) => el.type === 'text' && !el.containerId);

  // Captions: a standalone text right next to (or on top of) a single shape,
  // and not itself connected by an arrow, is folded into that shape's label.
  const captions = new Map<string, string[]>();
  const captionTexts = new Set<string>();
  const captionHosts = shapes.filter((s) => s.type !== 'freedraw');
  for (const t of standaloneText) {
    if (arrowTargets.has(t.id)) continue;
    const tb = boxOf(t);
    let best: SceneElement | undefined;
    let bestGap = Infinity;
    for (const s of captionHosts) {
      const g = boxGap(tb, boxOf(s));
      if (g < bestGap) {
        bestGap = g;
        best = s;
      }
    }
    if (best && bestGap <= opts.captionDistance) {
      captions.set(best.id, [...(captions.get(best.id) ?? []), textOf(t)]);
      captionTexts.add(t.id);
    }
  }

  const nodeEls = [
    ...shapes,
    ...frames.filter((f) => arrowTargets.has(f.id)),
    ...standaloneText.filter((t) => !captionTexts.has(t.id)),
  ];

  const labelFor = (el: SceneElement): string => {
    const own = el.type === 'text' ? textOf(el) : (boundLabel.get(el.id) ?? '');
    const caps = captions.get(el.id) ?? [];
    let label = own;
    if (caps.length) label = own ? `${own} (caption: ${caps.join(' / ')})` : caps.join(' / ');
    if (!label && FRAME_TYPES.has(el.type)) label = el.name ?? 'Frame';
    if (!label && el.type === 'image') label = '[image]';
    return cleanText(label, opts.maxLabelLength);
  };

  // Order nodes in reading order so n1 is the top-left one.
  let ordered = readingSort(nodeEls.map((el) => ({ el, box: boxOf(el) }))).map((x) => x.el);
  let truncated = false;
  if (ordered.length > opts.maxNodes) {
    ordered = ordered.slice(0, opts.maxNodes);
    truncated = true;
  }

  const refs: Record<string, string> = {};
  const shortOf = new Map<string, string>();
  ordered.forEach((el, i) => {
    const sid = `n${i + 1}`;
    shortOf.set(el.id, sid);
    refs[sid] = el.id;
  });
  // Arrows bound to a shape's label text connect to the shape itself.
  const resolve = (id: string | undefined): string | undefined => {
    if (!id) return undefined;
    if (shortOf.has(id)) return shortOf.get(id);
    const el = live.get(id);
    if (el?.type === 'text' && el.containerId) return shortOf.get(el.containerId);
    return undefined;
  };

  // Clusters: Excalidraw groups (outermost) and frames.
  const groups: GraphGroup[] = [];
  const clusterShort = new Map<string, string>();
  const clusterFor = (el: SceneElement): string | undefined => {
    const gid = el.groupIds?.length ? el.groupIds[el.groupIds.length - 1] : undefined;
    return gid ? `group:${gid}` : el.frameId ? `frame:${el.frameId}` : undefined;
  };
  const nodes: GraphNode[] = ordered.map((el) => {
    const label = labelFor(el);
    const node: GraphNode = {
      id: el.id,
      shortId: shortOf.get(el.id)!,
      kind: kindFor(el, label),
      label,
    };
    const key = clusterFor(el);
    if (key) {
      let gid = clusterShort.get(key);
      if (!gid) {
        gid = `g${clusterShort.size + 1}`;
        clusterShort.set(key, gid);
        const realId = key.slice(key.indexOf(':') + 1);
        const frame = key.startsWith('frame:') ? live.get(realId) : undefined;
        const group: GraphGroup = { id: gid, memberIds: [] };
        if (frame) group.title = cleanText(frame.name ?? 'Frame', opts.maxLabelLength);
        groups.push(group);
        refs[gid] = realId;
      }
      node.groupId = gid;
      groups.find((g) => g.id === gid)!.memberIds.push(node.shortId);
    }
    return node;
  });

  // Edges and dangling arrows.
  const edges: GraphEdge[] = [];
  const dangling: DanglingArrow[] = [];
  const sortedArrows = readingSort(arrows.map((el) => ({ el, box: boxOf(el) }))).map((x) => x.el);
  let arrowCount = 0;
  for (const a of sortedArrows) {
    const label = cleanText(boundLabel.get(a.id), opts.maxLabelLength) || undefined;
    let from = resolve(a.startBinding?.elementId);
    let to = resolve(a.endBinding?.elementId);
    if (from && to) {
      // Respect which end has the arrowhead.
      const headAtStart = !!a.startArrowhead;
      const headAtEnd = !!a.endArrowhead;
      if (headAtStart && !headAtEnd) [from, to] = [to, from];
      const push = (f: string, t: string) => {
        const e: GraphEdge = { from: f, to: t };
        if (label) e.label = label;
        edges.push(e);
      };
      push(from, to);
      if (headAtStart && headAtEnd) push(to, from);
      continue;
    }
    const sid = `a${++arrowCount}`;
    refs[sid] = a.id;
    const d: DanglingArrow = {
      arrowShortId: sid,
      end: !from && !to ? 'both' : !from ? 'start' : 'end',
    };
    if (label) d.label = label;
    if (from ?? to) d.attachedTo = (from ?? to)!;
    dangling.push(d);
  }

  const connected = new Set<string>();
  for (const e of edges) {
    connected.add(e.from);
    connected.add(e.to);
  }
  for (const d of dangling) if (d.attachedTo) connected.add(d.attachedTo);
  const orphans = nodes.filter((n) => !connected.has(n.shortId)).map((n) => n.shortId);

  const graph: BoardGraph = {
    nodes,
    edges,
    dangling,
    groups,
    orphans,
    readingOrder: nodes.map((n) => n.shortId),
    refs,
    wholeBoard,
  };
  if (truncated) graph.truncated = true;
  return graph;
}
