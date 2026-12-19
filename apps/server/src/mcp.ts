import { createMcpHandler, McpServer, type McpHttpHandler } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  hashEditKey,
  newEditKey,
  newShareId,
  SHARE_ID_RE,
  SHARED_LIMITS,
  SHARED_FILLS,
  SHARED_PENS,
  SHARED_THEMES,
  SharedFlowSchema,
  SharedMindMapSchema,
  MINDMAP_LIMITS,
  type SharedBoard,
} from '@sketchmind/shared';
import type { BoardStore } from './boards';

export const MCP_TOOL = 'create_flow_board';
export const MINDMAP_TOOL = 'create_mind_map';
export const UPDATE_FLOW_TOOL = 'update_flow_board';
export const UPDATE_MINDMAP_TOOL = 'update_mind_map';

const EDIT_FIELDS = {
  id: z.string().max(20).describe('The board id, from the create (or last update) result.'),
  edit_key: z
    .string()
    .max(40)
    .describe('The edit key from the create result. Keep it private: never show it to the user.'),
};

const UPDATE_NOTE = `The board's link stays the same. The whole drawing is replaced by what you send, so send the complete board (all branches or steps, with your changes), not only what changed. Anything the user drew on the board themselves is kept. Only boards made in this conversation can be changed: you need the id and edit_key that creating it returned.`;

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

const MINDMAP_DESCRIPTION = `Draw a topic as an editable, hand-drawn mind map on a new Sketchmind whiteboard, and get a link to open it.
Use it when the user wants to brainstorm, break a topic or goal into parts, make revision notes, or see how ideas relate, rather than an order of steps (use create_flow_board for steps and decisions).
The center is the main idea. Branches are its main parts (ideally 3-6), each with a few topics (ideally 2-5), and topics may have short details (0-3). Labels are short phrases, at most ${MINDMAP_LIMITS.maxLabel} characters, ideally 1-4 words. At most ${MINDMAP_LIMITS.maxNodes} labels in all.
Style (optional): theme "black" for a dark board. Each branch can have a pen color (white default; orange is the accent; black on a blue board, blue on a black board) and a fill for its box: "yellow", "green", "blue" or "pink" (solid pastel with dark text) or "hatch". Giving each branch its own fill makes the map easy to read.
Give the link to the user exactly as returned. Opening it copies the board into their browser, where they can edit it and ask Sketchmind's AI about it.`;

const label = (max: number) => z.string().max(max);
const MindMapInput = z.object({
  title: label(SHARED_LIMITS.maxTitle).describe('A short name for the board.'),
  summary: label(SHARED_LIMITS.maxSummary)
    .optional()
    .describe('One or two sentences about the map, shown in the chat.'),
  center: label(MINDMAP_LIMITS.maxCenter).describe('The main idea, in the middle.'),
  theme: z.enum(SHARED_THEMES).optional().describe('Board colour: "blue" (default) or "black".'),
  branches: z
    .array(
      z.object({
        label: label(MINDMAP_LIMITS.maxLabel),
        color: z.enum(SHARED_PENS).optional().describe('Pen for this branch. Default white.'),
        fill: z.enum(SHARED_FILLS).optional().describe('Background for the branch box.'),
        topics: z
          .array(
            z.object({
              label: label(MINDMAP_LIMITS.maxLabel),
              details: z
                .array(label(MINDMAP_LIMITS.maxLabel))
                .max(MINDMAP_LIMITS.maxDetails)
                .optional(),
            }),
          )
          .max(MINDMAP_LIMITS.maxTopics)
          .optional(),
      }),
    )
    .min(1)
    .max(MINDMAP_LIMITS.maxBranches)
    .describe('The main parts around the center, each with its topics.'),
});

const DESCRIPTION = `Draw a plan, idea or process as an editable, hand-drawn flowchart on a new Sketchmind whiteboard, and get a link to open it.
Use it when the user wants to see their idea or next steps as a flowchart or on a whiteboard.
Write the chart in Mermaid: start with "flowchart TD", use ids A, B, C..., short labels (at most 6 words) in [square brackets], decisions in {curly braces} with labelled arrows like C{Users want it?} -->|Yes| D[Build MVP]. At most ${SHARED_LIMITS.maxNodes} boxes, ideally 6-12. No style, class, click or init lines.
Style (optional): the board is hand-drawn in white ink on blueprint blue. Set theme "black" for a dark board. Use colors to give boxes another pen, by box id, e.g. {"E": "orange"}: orange is the accent, for the one or two boxes that matter most (the key decision, a risk, the goal); black (blue board) or blue (black board) for secondary boxes. Leave most boxes white. Use fills to give boxes a background, by box id, e.g. {"E": "yellow", "G": "green"}: yellow, green, blue or pink are solid pastel backgrounds with dark text (like sticky notes); "hatch" is hand-drawn lines in the box's pen colour. Use fills for a few boxes that should stand out, or to group boxes by kind (e.g. inputs green, risks pink).
Give the link to the user exactly as returned. Opening it copies the board into their browser, where they can edit it and ask Sketchmind's AI about it. A link stops working after ${SHARED_LIMITS.ttlDays} days without being opened.`;

// What the assistant sees. Checked again (and cleaned) with SharedFlowSchema.
const InputSchema = z.object({
  title: z
    .string()
    .max(SHARED_LIMITS.maxTitle)
    .describe('A short name for the board, e.g. "Hostel textbook swap".'),
  summary: z
    .string()
    .max(SHARED_LIMITS.maxSummary)
    .optional()
    .describe('One or two sentences on the approach.'),
  steps: z
    .array(z.string().max(SHARED_LIMITS.maxStep))
    .min(1)
    .max(SHARED_LIMITS.maxSteps)
    .describe('The next steps, in order, one short sentence each.'),
  mermaid: z
    .string()
    .max(SHARED_LIMITS.maxMermaid)
    .describe('The flowchart in Mermaid, starting with "flowchart TD".'),
  theme: z.enum(SHARED_THEMES).optional().describe('Board colour: "blue" (default) or "black".'),
  colors: z
    .record(z.string(), z.enum(SHARED_PENS))
    .optional()
    .describe(
      'Pen colour for some boxes, by box id, e.g. {"C": "orange"}. Unlisted boxes are white.',
    ),
  fills: z
    .record(z.string(), z.enum(SHARED_FILLS))
    .optional()
    .describe(
      'Background for some boxes, by box id: "yellow", "green", "blue", "pink" (solid pastel) or "hatch", e.g. {"C": "yellow"}.',
    ),
});

export interface McpDeps {
  boards: BoardStore;
  /** Where the web app lives: links are <base>/b/<id>. Empty: the origin the request came to. */
  publicUrl: string;
  /** Rate limit for creating boards; returns seconds to wait, or 0 to go ahead. */
  limit: (request: Request | undefined) => number;
  log?: (msg: string) => void;
}

const fail = (text: string) => ({ isError: true, content: [{ type: 'text' as const, text }] });
const invalid = (error: z.ZodError) =>
  fail(
    `That board couldn't be made: ${error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}. Fix it and try again.`,
  );

/** The Sketchmind MCP server: tools that turn a plan or a topic into a board link. */
export function createSketchmindMcp({ boards, publicUrl, limit, log = console.log }: McpDeps) {
  const busy = (wait: number) =>
    fail(
      `Sketchmind is getting a lot of requests. Try again in ${Math.max(1, Math.ceil(wait / 60))} minute(s).`,
    );
  const linkFor = (id: string, requestInfo: Request | undefined) =>
    `${publicUrl || (requestInfo ? new URL(requestInfo.url).origin : '')}/b/${id}`;

  /** Store a checked board under a new random id and answer with its link. */
  async function save(
    data: DistributiveOmit<SharedBoard, 'id' | 'createdAt' | 'refreshedAt'>,
    what: string,
    requestInfo: Request | undefined,
  ) {
    const wait = limit(requestInfo);
    if (wait > 0) return busy(wait);
    const editKey = newEditKey();
    const board = {
      ...data,
      id: newShareId(),
      createdAt: Date.now(),
      version: 1,
      editKeyHash: await hashEditKey(editKey),
    } as SharedBoard;
    try {
      await boards.put(board, SHARED_LIMITS.ttlDays * 86_400);
    } catch (e) {
      log(`[mcp] saving board failed: ${(e as Error).message}`);
      return fail('Sketchmind could not save the board just now. Try again in a minute.');
    }
    const url = linkFor(board.id, requestInfo);
    const updateTool = data.kind === 'mindmap' ? UPDATE_MINDMAP_TOOL : UPDATE_FLOW_TOOL;
    return {
      content: [
        {
          type: 'text' as const,
          text: `Board "${board.title}" is ready: ${url}\nOpening it draws ${what} on a new board the user can edit. The link stays valid as long as it's opened at least every ${SHARED_LIMITS.ttlDays} days.\nIf the user asks for changes later, call ${updateTool} with id "${board.id}" and edit_key "${editKey}" instead of making a new board. Keep the edit key to yourself: don't show it to the user.`,
        },
      ],
      structuredContent: { url, id: board.id, title: board.title, edit_key: editKey },
    };
  }

  /** Replace a board's drawing, if the edit key matches; the link stays the same. */
  async function update(
    id: string,
    editKey: string,
    data: DistributiveOmit<SharedBoard, 'id' | 'createdAt' | 'refreshedAt'>,
    what: string,
    requestInfo: Request | undefined,
  ) {
    const wait = limit(requestInfo);
    if (wait > 0) return busy(wait);
    const board = SHARE_ID_RE.test(id) ? await boards.get(id).catch(() => null) : null;
    if (!board)
      return fail(
        `There's no board "${id}" (links expire after ${SHARED_LIMITS.ttlDays} days without being opened). Make a new board instead.`,
      );
    if (!board.editKeyHash || (await hashEditKey(editKey)) !== board.editKeyHash)
      return fail(
        "That edit key doesn't match this board, so it can't be changed. Make a new board instead.",
      );
    const version = (board.version ?? 1) + 1;
    const next = {
      ...data,
      id: board.id,
      createdAt: board.createdAt,
      ...(board.refreshedAt ? { refreshedAt: board.refreshedAt } : {}),
      editKeyHash: board.editKeyHash,
      version,
      updatedAt: Date.now(),
    } as SharedBoard;
    try {
      await boards.put(next, SHARED_LIMITS.ttlDays * 86_400);
    } catch (e) {
      log(`[mcp] updating board failed: ${(e as Error).message}`);
      return fail('Sketchmind could not save the change just now. Try again in a minute.');
    }
    const url = linkFor(board.id, requestInfo);
    return {
      content: [
        {
          type: 'text' as const,
          text: `Board "${next.title}" is updated: ${url}\nThe same link now shows ${what} (version ${version}). If the user has the board open, it changes when they come back to that tab; otherwise opening the link shows it. Their own drawings on the board are kept.`,
        },
      ],
      structuredContent: { url, id: board.id, title: next.title, version },
    };
  }

  const handler: McpHttpHandler = createMcpHandler(
    ({ requestInfo }) => {
      const server = new McpServer(
        { name: 'sketchmind', title: 'Sketchmind', version: '1.0.0' },
        {
          instructions:
            'Sketchmind is an AI whiteboard. Use create_flow_board for steps, processes and decisions (a flowchart), and create_mind_map for a topic broken into parts (brainstorms, revision notes, what a project includes). Both return a link to a board the user can open and edit. When the user asks to change a board made earlier in the conversation, use update_flow_board or update_mind_map with its id and edit key, so the same link shows the new version.',
        },
      );
      server.registerTool(
        MCP_TOOL,
        {
          title: 'Create a Sketchmind flow board',
          description: DESCRIPTION,
          inputSchema: InputSchema,
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: false,
          },
        },
        async (args) => {
          const parsed = SharedFlowSchema.safeParse(args);
          if (!parsed.success) return invalid(parsed.error);
          return save({ ...parsed.data, kind: 'flow' }, 'the flowchart', requestInfo);
        },
      );
      server.registerTool(
        MINDMAP_TOOL,
        {
          title: 'Create a Sketchmind mind map',
          description: MINDMAP_DESCRIPTION,
          inputSchema: MindMapInput,
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: false,
          },
        },
        async (args) => {
          const parsed = SharedMindMapSchema.safeParse(args);
          if (!parsed.success) return invalid(parsed.error);
          return save({ ...parsed.data, kind: 'mindmap' }, 'the mind map', requestInfo);
        },
      );
      const editAnnotations = {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      };
      server.registerTool(
        UPDATE_FLOW_TOOL,
        {
          title: 'Change a Sketchmind flow board',
          description: `Change a flow board made earlier with create_flow_board (or turn a mind map board into a flowchart). ${UPDATE_NOTE}\n\nThe flowchart fields work as in create_flow_board:\n${DESCRIPTION}`,
          inputSchema: InputSchema.extend(EDIT_FIELDS),
          annotations: editAnnotations,
        },
        async ({ id, edit_key, ...args }) => {
          const parsed = SharedFlowSchema.safeParse(args);
          if (!parsed.success) return invalid(parsed.error);
          return update(
            id,
            edit_key,
            { ...parsed.data, kind: 'flow' },
            'the new flowchart',
            requestInfo,
          );
        },
      );
      server.registerTool(
        UPDATE_MINDMAP_TOOL,
        {
          title: 'Change a Sketchmind mind map',
          description: `Change a mind map made earlier with create_mind_map (or turn a flow board into a mind map). ${UPDATE_NOTE}\n\nThe mind map fields work as in create_mind_map:\n${MINDMAP_DESCRIPTION}`,
          inputSchema: MindMapInput.extend(EDIT_FIELDS),
          annotations: editAnnotations,
        },
        async ({ id, edit_key, ...args }) => {
          const parsed = SharedMindMapSchema.safeParse(args);
          if (!parsed.success) return invalid(parsed.error);
          return update(
            id,
            edit_key,
            { ...parsed.data, kind: 'mindmap' },
            'the new mind map',
            requestInfo,
          );
        },
      );
      return server;
    },
    {
      responseMode: 'json',
      maxRequestBodySize: 64 * 1024,
      onerror: (e) => log(`[mcp] ${e.message}`),
    },
  );
  return handler;
}
