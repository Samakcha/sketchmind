import { convertToExcalidrawElements } from '@excalidraw/excalidraw';
import type { ExcalidrawElementSkeleton } from '@excalidraw/excalidraw/data/transform';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import { THEMES, type BoardTheme } from '../theme/blueprint';

export interface SampleBoard {
  id: string;
  name: string;
  description: string;
  theme: BoardTheme;
  build: () => ExcalidrawElement[];
}

type Shape = 'rectangle' | 'ellipse' | 'diamond';

/** Tiny DSL so samples read like the diagrams they describe. */
function sketch(theme: BoardTheme) {
  const ink = THEMES[theme].defaultPen.hex;
  const items: ExcalidrawElementSkeleton[] = [];
  const boxes = new Map<string, { x: number; y: number; w: number; h: number }>();
  const style = { strokeColor: ink, roughness: 1, strokeWidth: 2 } as const;

  return {
    items,
    node(id: string, type: Shape, x: number, y: number, text: string, w = 180, h = 70) {
      boxes.set(id, { x, y, w, h });
      items.push({
        id,
        type,
        x,
        y,
        width: w,
        height: h,
        ...style,
        label: { text, strokeColor: ink, fontSize: 18 },
      } as ExcalidrawElementSkeleton);
      return id;
    },
    arrow(from: string, to: string, label?: string) {
      // Run from the edge of one box to the edge of the other, along the
      // line between their centres; Excalidraw then binds both ends.
      const a = boxes.get(from)!;
      const b = boxes.get(to)!;
      const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
      const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
      const dx = bc.x - ac.x;
      const dy = bc.y - ac.y;
      const edge = (box: typeof a, sign: number) => {
        const t = Math.min(
          dx ? box.w / 2 / Math.abs(dx) : Infinity,
          dy ? box.h / 2 / Math.abs(dy) : Infinity,
        );
        return { x: sign * dx * t, y: sign * dy * t };
      };
      const gap = 8 / Math.hypot(dx, dy);
      const s0 = edge(a, 1);
      const e0 = edge(b, -1);
      const start = { x: ac.x + s0.x + dx * gap, y: ac.y + s0.y + dy * gap };
      const end = { x: bc.x + e0.x - dx * gap, y: bc.y + e0.y - dy * gap };
      items.push({
        type: 'arrow',
        x: start.x,
        y: start.y,
        width: Math.abs(end.x - start.x),
        height: Math.abs(end.y - start.y),
        points: [
          [0, 0],
          [end.x - start.x, end.y - start.y],
        ],
        ...style,
        start: { id: from },
        end: { id: to },
        ...(label ? { label: { text: label, strokeColor: ink, fontSize: 16 } } : {}),
      } as ExcalidrawElementSkeleton);
    },
    text(x: number, y: number, text: string, fontSize = 18) {
      items.push({
        type: 'text',
        x,
        y,
        text,
        fontSize,
        strokeColor: ink,
      } as ExcalidrawElementSkeleton);
    },
    frame(name: string, children: string[]) {
      items.push({ type: 'frame', name, children, strokeColor: ink } as ExcalidrawElementSkeleton);
    },
    build: () =>
      convertToExcalidrawElements(items, { regenerateIds: false }) as ExcalidrawElement[],
  };
}

export const SAMPLE_BOARDS: SampleBoard[] = [
  {
    id: 'login-flow',
    name: 'Sample: Login flow',
    description: 'A sign-in flowchart with a missing branch. Try “Find gaps”.',
    theme: 'blue',
    build() {
      const s = sketch('blue');
      s.text(0, -90, 'Login flow (v1)', 28);
      s.node('start', 'ellipse', 0, 0, 'User opens app', 200, 70);
      s.node('has', 'diamond', -10, 130, 'Has account?', 220, 120);
      s.node('signup', 'rectangle', 330, 155, 'Sign up');
      s.node('creds', 'rectangle', 10, 320, 'Enter email + password');
      s.node('valid', 'diamond', -10, 460, 'Credentials valid?', 220, 120);
      s.node('dash', 'rectangle', 10, 650, 'Show dashboard');
      s.node('end', 'ellipse', 10, 790, 'End', 180, 60);
      s.arrow('start', 'has');
      s.arrow('has', 'creds', 'yes');
      s.arrow('has', 'signup', 'no');
      s.arrow('signup', 'creds');
      s.arrow('creds', 'valid');
      s.arrow('valid', 'dash', 'yes');
      s.arrow('dash', 'end');
      s.text(330, 500, 'TODO: forgot password?');
      return s.build();
    },
  },
  {
    id: 'study-notes',
    name: 'Sample: Study notes',
    description: 'Biology notes on photosynthesis. Try “Summarize”.',
    theme: 'black',
    build() {
      const s = sketch('black');
      s.text(0, -80, 'Photosynthesis (Biology, Unit 3)', 28);
      s.node(
        'where',
        'rectangle',
        0,
        0,
        'Happens in chloroplasts.\nChlorophyll absorbs light.',
        300,
        90,
      );
      s.node(
        'in',
        'rectangle',
        340,
        0,
        'Inputs: sunlight, water (H2O),\ncarbon dioxide (CO2)',
        300,
        90,
      );
      s.node('out', 'rectangle', 680, 0, 'Outputs: glucose (C6H12O6),\noxygen (O2)', 300, 90);
      s.node(
        'light',
        'rectangle',
        0,
        180,
        'Light-dependent reactions\n(thylakoid membranes):\nsplit water → O2, make ATP + NADPH',
        360,
        120,
      );
      s.node(
        'calvin',
        'rectangle',
        520,
        180,
        'Calvin cycle (stroma):\nuses ATP + NADPH to fix CO2\ninto glucose',
        360,
        120,
      );
      s.arrow('light', 'calvin', 'ATP + NADPH');
      s.text(0, 360, 'Equation: 6CO2 + 6H2O + light → C6H12O6 + 6O2', 20);
      s.text(0, 410, 'Exam tip: know where each stage happens!', 18);
      s.frame('Photosynthesis', ['where', 'in', 'out', 'light', 'calvin']);
      return s.build();
    },
  },
  {
    id: 'architecture',
    name: 'Sample: Web app architecture',
    description: 'A small system diagram. Pick “Developer” mode and try “Find gaps”.',
    theme: 'blue',
    build() {
      const s = sketch('blue');
      s.text(0, -80, 'Shop: system architecture', 28);
      s.node('browser', 'ellipse', 0, 120, 'Browser');
      s.node('cdn', 'rectangle', 260, 120, 'CDN (static files)');
      s.node('api', 'rectangle', 540, 120, 'API server (Node)');
      s.node('db', 'rectangle', 820, 40, 'PostgreSQL\n(single instance)', 200, 80);
      s.node('pay', 'rectangle', 820, 200, 'Payment provider', 200, 70);
      s.node('worker', 'rectangle', 540, 300, 'Email worker');
      s.arrow('browser', 'cdn');
      s.arrow('cdn', 'api', '/api/*');
      s.arrow('api', 'db', 'SQL');
      s.arrow('api', 'pay', 'charge');
      s.arrow('api', 'worker', 'send receipt');
      s.frame('Backend', ['api', 'db', 'worker']);
      return s.build();
    },
  },
];
