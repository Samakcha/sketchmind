import { z } from 'zod';
import { PRESET_MODES } from './schemas';
import { MEMORY_LIMITS } from './memory';

/**
 * Idea → flow: the user describes an idea; the AI asks a few questions if it
 * needs to, then writes the next steps and a flowchart (Mermaid) that the app
 * draws on the board.
 */
export const IDEA_LIMITS = { maxIdea: 4000, maxAnswer: 600, maxQuestions: 3 } as const;

export const IdeaRequestSchema = z.object({
  step: z.enum(['questions', 'plan']),
  idea: z.string().trim().min(10).max(IDEA_LIMITS.maxIdea),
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
