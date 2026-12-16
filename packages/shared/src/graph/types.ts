/**
 * The minimal slice of an Excalidraw element that the graph code reads.
 * Real `ExcalidrawElement`s satisfy this structurally, so this package
 * does not need to depend on `@excalidraw/excalidraw`.
 */
export interface SceneElement {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isDeleted?: boolean;
  groupIds?: readonly string[];
  frameId?: string | null;
  boundElements?: readonly { id: string; type: string }[] | null;
  /** text elements */
  text?: string;
  originalText?: string;
  containerId?: string | null;
  /** arrows */
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
  startArrowhead?: string | null;
  endArrowhead?: string | null;
  points?: readonly (readonly [number, number])[];
  /** frames */
  name?: string | null;
}

export const NODE_KINDS = [
  'process',
  'decision',
  'start_end',
  'note',
  'image',
  'sketch',
  'frame',
] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

export interface GraphNode {
  /** Real Excalidraw element id. */
  id: string;
  /** Short id the AI uses, e.g. "n3". */
  shortId: string;
  kind: NodeKind;
  label: string;
  /** Short id of the cluster (group or frame) this node belongs to, e.g. "g1". */
  groupId?: string;
}

export interface GraphEdge {
  /** Short ids. */
  from: string;
  to: string;
  label?: string;
}

export interface DanglingArrow {
  arrowShortId: string;
  end: 'start' | 'end' | 'both';
  label?: string;
  /** Short id of the node on the attached end, if any. */
  attachedTo?: string;
}

export interface GraphGroup {
  /** Short id, e.g. "g1". */
  id: string;
  title?: string;
  /** Short ids of member nodes. */
  memberIds: string[];
}

export interface BoardGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  dangling: DanglingArrow[];
  groups: GraphGroup[];
  /** Short ids of nodes with no edges at all. */
  orphans: string[];
  /** Short ids, top-to-bottom then left-to-right. */
  readingOrder: string[];
  /** Short id (n*, a*, g*) → Excalidraw element id, for linking back to the canvas. */
  refs: Record<string, string>;
  /** True when the selection was bigger than the node cap and got cut. */
  truncated?: boolean;
  /** True when the selection was empty, so the whole board was used. */
  wholeBoard: boolean;
}
