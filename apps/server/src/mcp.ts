import { createMcpHandler, McpServer, type McpHttpHandler } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  newShareId,
  SHARED_LIMITS,
  SHARED_FILLS,
  SHARED_PENS,
  SHARED_THEMES,
  SharedFlowSchema,
  type SharedBoard,
} from '@sketchmind/shared';
import type { BoardStore } from './boards';

export const MCP_TOOL = 'create_flow_board';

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

/** The Sketchmind MCP server: one tool that turns a plan into a board link. */
export function createSketchmindMcp({ boards, publicUrl, limit, log = console.log }: McpDeps) {
  const handler: McpHttpHandler = createMcpHandler(
    ({ requestInfo }) => {
      const server = new McpServer(
        { name: 'sketchmind', title: 'Sketchmind', version: '1.0.0' },
        {
          instructions:
            'Sketchmind is an AI whiteboard. Use create_flow_board to turn an idea or plan into a flowchart board the user can open and edit.',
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
          const wait = limit(requestInfo);
          if (wait > 0)
            return fail(
              `Sketchmind is getting a lot of requests. Try again in ${Math.max(1, Math.ceil(wait / 60))} minute(s).`,
            );
          const parsed = SharedFlowSchema.safeParse(args);
          if (!parsed.success)
            return fail(
              `That board couldn't be made: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}. Fix it and try again.`,
            );
          const board: SharedBoard = { ...parsed.data, id: newShareId(), createdAt: Date.now() };
          try {
            await boards.put(board, SHARED_LIMITS.ttlDays * 86_400);
          } catch (e) {
            log(`[mcp] saving board failed: ${(e as Error).message}`);
            return fail('Sketchmind could not save the board just now. Try again in a minute.');
          }
          const base = publicUrl || (requestInfo ? new URL(requestInfo.url).origin : '');
          const url = `${base}/b/${board.id}`;
          return {
            content: [
              {
                type: 'text' as const,
                text: `Board "${board.title}" is ready: ${url}\nOpening it draws the flowchart on a new board the user can edit. The link stays valid as long as it's opened at least every ${SHARED_LIMITS.ttlDays} days.`,
              },
            ],
            structuredContent: { url, id: board.id, title: board.title },
          };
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
