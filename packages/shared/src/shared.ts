import { z } from 'zod';

/**
 * Shared flow boards: an AI assistant (through the Sketchmind MCP) sends a plan
 * and a Mermaid flowchart, the server keeps it under a random id, and opening
 * /b/<id> draws it on a new board in the visitor's browser.
 */
export const SHARED_LIMITS = {
  maxTitle: 120,
  maxSummary: 600,
  maxStep: 300,
  maxSteps: 15,
  maxMermaid: 8000,
  maxNodes: 40,
  /** Links stop working after this many days without being opened. */
  ttlDays: 90,
  /** Opening a link restarts its clock, at most this often (each restart is a storage write). */
  refreshDays: 7,
  maxColors: 40,
} as const;

/** Board colours an assistant can pick. */
export const SHARED_THEMES = ['blue', 'black'] as const;
/**
 * Pen colours for boxes. White is the default ink on both boards; black and
 * blue are each other's counterpart (black on the blue board, blue on the
 * black one), and orange is the accent on both.
 */
export const SHARED_PENS = ['white', 'black', 'blue', 'orange'] as const;
export type SharedPen = (typeof SHARED_PENS)[number];
/** Box backgrounds: Excalidraw's pastel swatches, or hatching in the box's pen. */
export const SHARED_FILLS = ['yellow', 'green', 'blue', 'pink', 'hatch'] as const;
export type SharedFill = (typeof SHARED_FILLS)[number];
const BOX_ID = z.string().regex(/^[A-Za-z]\w{0,30}$/);

/** 10 characters from a 31-letter alphabet (no 0/o, 1/l/i): about 50 bits, unguessable. */
const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const ID_LENGTH = 10;
export const SHARE_ID_RE = new RegExp(`^[${ID_ALPHABET}]{${ID_LENGTH}}$`);

/** Web Crypto, present in browsers, Workers and Node 20+ (the shared package has no DOM types). */
const webCrypto = (
  globalThis as unknown as {
    crypto: {
      getRandomValues<T extends Uint8Array>(a: T): T;
      subtle: { digest(alg: string, data: Uint8Array): Promise<ArrayBuffer> };
    };
  }
).crypto;

/** A secret that lets whoever made a board (the assistant) change it later. */
export const newEditKey = () => `${newShareId()}${newShareId()}`;

/** Edit keys are stored only as a SHA-256 hash, never as they are. */
export async function hashEditKey(key: string): Promise<string> {
  // The shared package builds without DOM types, so TextEncoder is looked up on globalThis.
  const { TextEncoder: Encoder } = globalThis as unknown as {
    TextEncoder: new () => { encode(s: string): Uint8Array };
  };
  const digest = await webCrypto.subtle.digest('SHA-256', new Encoder().encode(key));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function newShareId(): string {
  const bytes = webCrypto.getRandomValues(new Uint8Array(ID_LENGTH));
  // 248 is the largest multiple of 31 below 256; skipping above it keeps every letter equally likely.
  let id = '';
  while (id.length < ID_LENGTH) {
    for (const b of bytes) {
      if (b < 248 && id.length < ID_LENGTH) id += ID_ALPHABET[b % ID_ALPHABET.length];
    }
    webCrypto.getRandomValues(bytes);
  }
  return id;
}

/**
 * Why a flowchart is refused, or null when it's fine. Interactive or styling
 * directives (click handlers, init blocks, classes) are not allowed: the
 * chart only describes boxes and arrows.
 */
export function mermaidProblem(src: string): string | null {
  const text = src.trim();
  if (!/^(flowchart|graph)\s+(TD|TB|BT|LR|RL)\b/i.test(text))
    return 'The chart must start with "flowchart TD" (or LR).';
  const lines = text.split('\n').map((l) => l.trim());
  if (
    lines.some((l) => /^(click|style|classDef|class|linkStyle)\b/i.test(l) || l.startsWith('%%{'))
  )
    return 'Leave out click, style, class and init lines; the board draws its own style.';
  const ids = new Set(text.match(/\b[A-Za-z][\w]*(?=\s*[[({>])/g) ?? []);
  if (ids.size > SHARED_LIMITS.maxNodes)
    return `Keep the chart to at most ${SHARED_LIMITS.maxNodes} boxes.`;
  return null;
}

const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .transform((s) => s.replace(/\s+/g, ' '));

export const SharedFlowSchema = z.object({
  title: line(SHARED_LIMITS.maxTitle),
  summary: line(SHARED_LIMITS.maxSummary).optional(),
  steps: z.array(line(SHARED_LIMITS.maxStep)).min(1).max(SHARED_LIMITS.maxSteps),
  mermaid: z
    .string()
    .trim()
    .max(SHARED_LIMITS.maxMermaid)
    .superRefine((s, ctx) => {
      const problem = mermaidProblem(s);
      if (problem) ctx.addIssue({ code: 'custom', message: problem });
    }),
  theme: z.enum(SHARED_THEMES).optional(),
  /** Box id in the chart (A, B, ...) → pen colour. Boxes not listed use white. */
  colors: z
    .record(BOX_ID, z.enum(SHARED_PENS))
    .refine((r) => Object.keys(r).length <= SHARED_LIMITS.maxColors, {
      message: `Colour at most ${SHARED_LIMITS.maxColors} boxes.`,
    })
    .optional(),
  /**
   * Box id → background: a solid pastel (like Excalidraw's own background
   * swatches, with dark text) or "hatch" (hand-drawn lines in the box's pen).
   * A plain list of ids, from the first version, means hatch.
   */
  fills: z
    .union([
      z
        .array(BOX_ID)
        .transform((ids) => Object.fromEntries(ids.map((id) => [id, 'hatch' as const]))),
      z.record(BOX_ID, z.enum(SHARED_FILLS)),
    ])
    .refine((r) => Object.keys(r).length <= SHARED_LIMITS.maxColors, {
      message: `Fill at most ${SHARED_LIMITS.maxColors} boxes.`,
    })
    .optional(),
});
export type SharedFlowInput = z.input<typeof SharedFlowSchema>;
export type SharedFlow = z.output<typeof SharedFlowSchema>;

export const MINDMAP_LIMITS = {
  maxLabel: 60,
  maxCenter: 80,
  maxBranches: 8,
  maxTopics: 8,
  maxDetails: 6,
  /** Every label on the map, centre included. */
  maxNodes: 80,
} as const;

const node = (label: number) => line(label);

/**
 * A mind map: one central idea, branches around it, topics under each branch
 * and short details under each topic. Three fixed levels keep it readable
 * (and simple for assistants to fill in).
 */
export const SharedMindMapSchema = z
  .object({
    title: line(SHARED_LIMITS.maxTitle),
    summary: line(SHARED_LIMITS.maxSummary).optional(),
    center: node(MINDMAP_LIMITS.maxCenter),
    theme: z.enum(SHARED_THEMES).optional(),
    branches: z
      .array(
        z.object({
          label: node(MINDMAP_LIMITS.maxLabel),
          color: z.enum(SHARED_PENS).optional(),
          fill: z.enum(SHARED_FILLS).optional(),
          topics: z
            .array(
              z.object({
                label: node(MINDMAP_LIMITS.maxLabel),
                details: z
                  .array(node(MINDMAP_LIMITS.maxLabel))
                  .max(MINDMAP_LIMITS.maxDetails)
                  .optional(),
              }),
            )
            .max(MINDMAP_LIMITS.maxTopics)
            .optional(),
        }),
      )
      .min(1)
      .max(MINDMAP_LIMITS.maxBranches),
  })
  .refine((m) => mindMapSize(m) <= MINDMAP_LIMITS.maxNodes, {
    message: `Keep the mind map to at most ${MINDMAP_LIMITS.maxNodes} labels in all.`,
  });
export type SharedMindMap = z.output<typeof SharedMindMapSchema>;
export type MindMapBranch = SharedMindMap['branches'][number];

/** How many labels a mind map has, centre included. */
export function mindMapSize(m: { branches: { topics?: { details?: unknown[] }[] }[] }): number {
  let n = 1;
  for (const b of m.branches) {
    n += 1;
    for (const t of b.topics ?? []) n += 1 + (t.details?.length ?? 0);
  }
  return n;
}

/** What the server stores and GET /api/boards/:id returns. Boards without a kind are flows. */
export type SharedBoard = (
  (SharedFlow & { kind?: 'flow' }) | (SharedMindMap & { kind: 'mindmap' })
) & {
  id: string;
  createdAt: number;
  /** Last time opening the link restarted its clock. */
  refreshedAt?: number;
  /** Goes up by one each time the assistant changes the board (1, or missing, at first). */
  version?: number;
  /** When the assistant last changed it. */
  updatedAt?: number;
  /** SHA-256 of the edit key. Stays on the server: never sent to the app. */
  editKeyHash?: string;
};

/** A board as the app gets it: everything but the edit key's hash. */
export function publicBoard(b: SharedBoard): SharedBoard {
  const { editKeyHash: _hidden, ...rest } = b;
  void _hidden;
  return rest as SharedBoard;
}

/** The mind map as a Markdown outline, for the chat. */
export function mindMapToMarkdown(
  m: Pick<SharedMindMap, 'title' | 'summary' | 'center' | 'branches'>,
) {
  const lines = [`# ${m.title}`];
  if (m.summary) lines.push('', m.summary);
  lines.push('', `**${m.center}**`, '');
  for (const b of m.branches) {
    lines.push(`- **${b.label}**`);
    for (const t of b.topics ?? []) {
      lines.push(`  - ${t.label}`);
      for (const d of t.details ?? []) lines.push(`    - ${d}`);
    }
  }
  return lines.join('\n');
}

/** Chat text for any shared board. */
export const sharedBoardText = (b: SharedBoard) =>
  b.kind === 'mindmap' ? mindMapToMarkdown(b) : sharedToMarkdown(b);

/** The title and steps as Markdown, the same shape as Idea → flow's plan text. */
export function sharedToMarkdown(b: Pick<SharedFlow, 'title' | 'summary' | 'steps'>): string {
  const steps = b.steps.map((s, i) => `${i + 1}. ${s.replace(/^\d+[.)]\s*/, '')}`).join('\n');
  return [`# ${b.title}`, b.summary, `## Next steps\n${steps}`].filter(Boolean).join('\n\n');
}
