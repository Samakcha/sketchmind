/**
 * Outlines for the "thinking" icon (pen → paper → drawn line). Each shape is
 * resampled to the same number of points so one can morph smoothly into the next.
 */
type Pt = [number, number];

const N = 48;

function resample(poly: Pt[], n = N): Pt[] {
  const pts = [...poly, poly[0]!];
  const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i]![0], p[1] - pts[i]![1]));
  const total = seg.reduce((a, b) => a + b, 0);
  const out: Pt[] = [];
  let i = 0;
  let acc = 0;
  for (let k = 0; k < n; k++) {
    const d = (k / n) * total;
    while (i < seg.length - 1 && acc + seg[i]! < d) acc += seg[i++]!;
    const t = seg[i] ? (d - acc) / seg[i]! : 0;
    const a = pts[i]!;
    const b = pts[i + 1]!;
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

const toPath = (pts: Pt[]) =>
  `M${pts.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join(' L')} Z`;

// A pencil lying on the diagonal, tip at the bottom left.
function pen(): Pt[] {
  const d: Pt = [Math.SQRT1_2, -Math.SQRT1_2];
  const n: Pt = [Math.SQRT1_2, Math.SQRT1_2];
  const at = (s: number, w: number): Pt => [4 + d[0] * s + n[0] * w, 20 + d[1] * s + n[1] * w];
  return [
    at(0, 0),
    at(5, 2.4),
    at(17, 2.4),
    at(19.5, 1.2),
    at(19.5, -1.2),
    at(17, -2.4),
    at(5, -2.4),
  ];
}

// A sheet of paper with a folded top-right corner.
function paper(): Pt[] {
  return [
    [6, 3.5],
    [14, 3.5],
    [18.5, 8],
    [18.5, 20.5],
    [6, 20.5],
  ];
}

// A hand-drawn wavy line, traced there and back so it renders as a stroke.
function line(): Pt[] {
  const fwd: Pt[] = [];
  for (let k = 0; k <= 20; k++) {
    const x = 2.5 + (19 * k) / 20;
    fwd.push([x, 12 + Math.sin((k / 20) * Math.PI * 2.5) * 4]);
  }
  return [...fwd, ...fwd.slice(1, -1).reverse()];
}

export interface MorphShape {
  d: string;
  /** How filled the shape looks: solid objects are tinted, the line is just ink. */
  fill: number;
  rotate: number;
}

export const MORPH_SHAPES: MorphShape[] = [
  { d: toPath(resample(pen())), fill: 0.28, rotate: 0 },
  { d: toPath(resample(paper())), fill: 0.14, rotate: -4 },
  { d: toPath(resample(line())), fill: 0, rotate: 0 },
];
