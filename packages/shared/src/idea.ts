import { z } from 'zod';
import { PRESET_MODES } from './schemas';
import { MEMORY_LIMITS } from './memory';
import {
  MINDMAP_LIMITS,
  SHARED_FILLS,
  SHARED_LIMITS,
  SHARED_PENS,
  SharedMindMapSchema,
  type SharedMindMap,
} from './shared';

/**
 * Idea → flow: the user describes an idea; the AI asks a few questions if it
 * needs to, then writes the next steps and a flowchart (Mermaid) that the app
 * draws on the board.
 */
export const IDEA_LIMITS = { maxIdea: 4000, maxAnswer: 600, maxQuestions: 3 } as const;

export const IdeaRequestSchema = z.object({
  step: z.enum(['questions', 'plan']),
  /** A flowchart of next steps, or a mind map of a topic (a topic can be one word). */
  kind: z.enum(['flow', 'mindmap']).default('flow'),
  idea: z.string().trim().min(2).max(IDEA_LIMITS.maxIdea),
  mode: z.enum(PRESET_MODES).default('general'),
  answers: z
    .array(
      z.object({
        question: z.string().max(300),
        answer: z.string().max(IDEA_LIMITS.maxAnswer),
      }),
    )
    .max(IDEA_LIMITS.maxQuestions)
    .optional(),
  memories: z
    .array(z.string().min(1).max(MEMORY_LIMITS.maxChars))
    .max(MEMORY_LIMITS.maxSent)
    .optional(),
});
export type IdeaRequest = z.input<typeof IdeaRequestSchema>;
/** Shortest idea for a flowchart; a mind map's topic can be a single word. */
export const minIdeaLength = (kind: 'flow' | 'mindmap' = 'flow') => (kind === 'flow' ? 10 : 2);

/** The questions step's answer: {"questions": [...]}, tolerating code fences and chatter. */
export function parseQuestions(raw: string): string[] {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return [];
  try {
    const j = JSON.parse(raw.slice(start, end + 1)) as { questions?: unknown };
    if (!Array.isArray(j.questions)) return [];
    return j.questions
      .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
      .map((q) => q.trim().slice(0, 300))
      .slice(0, IDEA_LIMITS.maxQuestions);
  } catch {
    return [];
  }
}

/**
 * Split the plan into the part to show (title and next steps) and the
 * flowchart. The chart is the first ```mermaid block (or a bare block starting
 * with "flowchart"/"graph").
 */
export function splitPlan(raw: string): { text: string; mermaid: string | null } {
  const fence = /```(?:mermaid)?[ \t]*\n([\s\S]*?)```/i;
  const m = raw.match(fence);
  if (m && /^\s*(flowchart|graph)\b/i.test(m[1]!)) {
    return {
      text: raw
        .replace(m[0], '')
        .replace(/\n{3,}/g, '\n\n')
        .trim(),
      mermaid: m[1]!.trim(),
    };
  }
  return { text: raw.trim(), mermaid: null };
}

/**
 * The AI's mind map (JSON), tidied to fit: labels cut to length, lists cut to
 * their limits, unknown colours and fills dropped, and details trimmed until
 * the whole map fits. Returns null when there's no usable map in it.
 */
export function parseMindMap(raw: string): SharedMindMap | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
  const str = (v: unknown, max: number) =>
    typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null;
  const list = (v: unknown) => (Array.isArray(v) ? (v as unknown[]) : []);
  const pick = <T extends string>(v: unknown, from: readonly T[]) =>
    from.includes(v as T) ? (v as T) : undefined;
  const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

  const center = str(j.center, MINDMAP_LIMITS.maxCenter);
  if (!center) return null;
  const branches = list(j.branches)
    .map((b) => {
      const o = obj(b);
      const label = str(o.label, MINDMAP_LIMITS.maxLabel);
      if (!label) return null;
      const topics = list(o.topics)
        .map((t) => {
          const to = obj(t);
          const tl = str(typeof t === 'string' ? t : to.label, MINDMAP_LIMITS.maxLabel);
          if (!tl) return null;
          const details = list(to.details)
            .map((d) => str(d, MINDMAP_LIMITS.maxLabel))
            .filter((d): d is string => !!d)
            .slice(0, MINDMAP_LIMITS.maxDetails);
          return { label: tl, ...(details.length ? { details } : {}) };
        })
        .filter((t) => !!t)
        .slice(0, MINDMAP_LIMITS.maxTopics);
      const color = pick(o.color, SHARED_PENS);
      const fill = pick(o.fill, SHARED_FILLS);
      return {
        label,
        ...(color ? { color } : {}),
        ...(fill ? { fill } : {}),
        ...(topics.length ? { topics } : {}),
      };
    })
    .filter((b) => !!b)
    .slice(0, MINDMAP_LIMITS.maxBranches);
  if (!branches.length) return null;

  // Too many labels in all: drop the last details first, then the last topics.
  const count = () =>
    1 +
    branches.reduce(
      (n, b) => n + 1 + (b.topics ?? []).reduce((m, t) => m + 1 + (t.details?.length ?? 0), 0),
      0,
    );
  const trim = (level: 'details' | 'topics') => {
    for (let i = branches.length - 1; i >= 0 && count() > MINDMAP_LIMITS.maxNodes; i--) {
      const b = branches[i]!;
      if (level === 'topics') {
        while (count() > MINDMAP_LIMITS.maxNodes && (b.topics?.length ?? 0) > 1) b.topics!.pop();
      } else {
        for (const t of [...(b.topics ?? [])].reverse()) {
          while (count() > MINDMAP_LIMITS.maxNodes && t.details?.length) t.details.pop();
        }
      }
    }
  };
  trim('details');
  trim('topics');

  const title = str(j.title, SHARED_LIMITS.maxTitle) ?? center;
  const summary = str(j.summary, SHARED_LIMITS.maxSummary);
  const parsed = SharedMindMapSchema.safeParse({
    title,
    ...(summary ? { summary } : {}),
    center,
    branches,
  });
  return parsed.success ? parsed.data : null;
}

/**
 * Split a chat answer into the text to show and the mind map it asks the app to draw: a
 * ```mindmap block (or a ```json one holding a map). Works while the answer streams: from the
 * first characters of a block on, it is hidden and `drawing` is true.
 */
export function extractMindMap(raw: string): {
  text: string;
  /** A map is being written or is complete. */
  drawing: boolean;
  /** The finished map; null if there is none, or it can't be used. */
  map: SharedMindMap | null;
} {
  const open = /```[ \t]*(mindmap|json)\b[^\n]*(?:\n|$)/i.exec(raw);
  if (open) {
    const rest = raw.slice(open.index + open[0].length);
    const close = rest.indexOf('```');
    const body = close < 0 ? rest : rest.slice(0, close);
    const isMap = open[1]!.toLowerCase() === 'mindmap' || /"(center|branches)"\s*:/.test(body);
    if (isMap) {
      const after = close < 0 ? '' : rest.slice(close + 3);
      const text = `${raw.slice(0, open.index).trimEnd()}\n\n${after.trim()}`.trim();
      return { text, drawing: true, map: parseMindMap(body) };
    }
    return { text: raw, drawing: false, map: null };
  }
  // The opening line of a block, still being typed. (An even number of fences means the
  // last one closes a block, so it stays.)
  const tail = /(?:^|\n)(`{1,3})[ \t]*([a-z]*)$/i.exec(raw);
  const opening = tail && (tail[1]!.length < 3 || raw.split('```').length % 2 === 0);
  const word = tail?.[2]?.toLowerCase() ?? '';
  if (tail && opening && ('mindmap'.startsWith(word) || 'json'.startsWith(word)))
    return { text: raw.slice(0, tail.index).trimEnd(), drawing: false, map: null };
  return { text: raw, drawing: false, map: null };
}
