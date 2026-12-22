import { z } from 'zod';
import { NODE_KINDS } from '../graph/types';
import { MEMORY_LIMITS } from '../memory';

export const AI_ACTIONS = [
  'summarize',
  'explain',
  'find_gaps',
  'tasks',
  'document',
  'brief',
] as const;
export type AIAction = (typeof AI_ACTIONS)[number];

export const PRESET_MODES = ['general', 'student', 'developer', 'product'] as const;
export type PresetMode = (typeof PRESET_MODES)[number];

export const ISSUE_TYPES = [
  'missing_branch',
  'dead_end',
  'infinite_loop',
  'dangling_arrow',
  'unlabeled_decision',
  'orphan_node',
  'unclear_label',
  'duplicate',
  'other',
] as const;
export type IssueType = (typeof ISSUE_TYPES)[number];

export const SEVERITIES = ['high', 'medium', 'low'] as const;
export type Severity = (typeof SEVERITIES)[number];

/** One problem in a diagram, as the AI must return it. */
export const IssueSchema = z.object({
  type: z.enum(ISSUE_TYPES),
  severity: z.enum(SEVERITIES),
  message: z.string().min(1),
  nodeIds: z.array(z.string()).default([]),
  suggestion: z.string().optional(),
});
export type AIIssue = z.infer<typeof IssueSchema>;

export const FindGapsResultSchema = z.object({
  issues: z.array(IssueSchema),
  overall: z.string(),
});
export type FindGapsResult = z.infer<typeof FindGapsResultSchema>;

/** An issue shown in the panel: from the instant code checks or from the AI. */
export type Issue = AIIssue & { source: 'check' | 'ai' };

const shortId = z.string().max(16);
const label = z.string().max(2000);

export const BoardGraphSchema = z.object({
  nodes: z.array(
    z.object({
      id: z.string().max(64),
      shortId,
      kind: z.enum(NODE_KINDS),
      label,
      groupId: shortId.optional(),
    }),
  ),
  edges: z.array(z.object({ from: shortId, to: shortId, label: label.optional() })),
  dangling: z.array(
    z.object({
      arrowShortId: shortId,
      end: z.enum(['start', 'end', 'both']),
      label: label.optional(),
      attachedTo: shortId.optional(),
    }),
  ),
  groups: z.array(z.object({ id: shortId, title: label.optional(), memberIds: z.array(shortId) })),
  orphans: z.array(shortId),
  readingOrder: z.array(shortId),
  refs: z.record(z.string(), z.string()),
  truncated: z.boolean().optional(),
  wholeBoard: z.boolean(),
});

export const AIRequestSchema = z.object({
  action: z.enum(AI_ACTIONS),
  mode: z.enum(PRESET_MODES).default('general'),
  graph: BoardGraphSchema,
});
export type AIRequest = z.input<typeof AIRequestSchema>;

/** Limits for the assistant chat. The server trims older turns to fit its own budget. */
export const CHAT_LIMITS = { maxMessages: 40, maxMessageChars: 8000, maxBoardName: 120 } as const;

export const ChatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(CHAT_LIMITS.maxMessageChars),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const ChatRequestSchema = z.object({
  mode: z.enum(PRESET_MODES).default('general'),
  graph: BoardGraphSchema,
  /** Conversation so far, oldest first; the last one is the user's new question. */
  messages: z
    .array(ChatMessageSchema)
    .min(1)
    .max(CHAT_LIMITS.maxMessages)
    .refine((m) => m[m.length - 1]?.role === 'user', 'The last message must be from the user.'),
  boardName: z.string().max(CHAT_LIMITS.maxBoardName).optional(),
  /** What the AI remembers about the user that may help with this question. */
  memories: z
    .array(z.string().min(1).max(MEMORY_LIMITS.maxChars))
    .max(MEMORY_LIMITS.maxSent)
    .optional(),
  /** Memory is on: the AI may mark new things to remember. */
  remember: z.boolean().optional(),
});
export type ChatRequest = z.input<typeof ChatRequestSchema>;

/**
 * Events the server streams back (Server-Sent Events over a POST response).
 * `event:` is the key below, `data:` is the JSON payload.
 */
export interface AIStreamEvents {
  meta: { provider: string; model?: string; cached?: boolean };
  delta: { text: string };
  status: { message: string };
  result: FindGapsResult;
  error: { code: AIErrorCode; message: string; retryAfterSeconds?: number };
  done: Record<string, never>;
}
export type AIStreamEventName = keyof AIStreamEvents;

export type AIErrorCode =
  | 'rate_limited'
  | 'too_large'
  | 'bad_request'
  | 'no_provider'
  | 'provider_failed'
  | 'invalid_output'
  | 'not_found';

/** Parse a model reply as find-gaps JSON, tolerating ```json fences and stray prose. */
export function parseFindGaps(
  raw: string,
): { ok: true; value: FindGapsResult } | { ok: false; error: string } {
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) text = fence[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start)
    return { ok: false, error: 'No JSON object found in the reply.' };
  let data: unknown;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch (e) {
    return { ok: false, error: `Invalid JSON: ${(e as Error).message}` };
  }
  const parsed = FindGapsResultSchema.safeParse(data);
  if (!parsed.success) {
    const msg = parsed.error.issues
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ');
    return { ok: false, error: `JSON does not match the schema: ${msg}` };
  }
  return { ok: true, value: parsed.data };
}

/** Last line the model writes in a brief when the board holds more than 6 bullets can cover. */
export const BRIEF_MORE_MARKER = 'MORE';

/**
 * Split a (possibly still streaming) brief into the bullets to show and whether the
 * model said there's more. A half-written marker on the last line is hidden too.
 */
export function parseBrief(raw: string): { text: string; more: boolean } {
  const lines = raw.replace(/\s+$/, '').split('\n');
  let more = false;
  const last = lines[lines.length - 1]?.trim() ?? '';
  if (last && BRIEF_MORE_MARKER.startsWith(last.replace(/[*_`.]/g, ''))) {
    more = last.replace(/[*_`.]/g, '') === BRIEF_MORE_MARKER;
    lines.pop();
  }
  return { text: lines.join('\n').trimEnd(), more };
}
