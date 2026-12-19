import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { streamSSE, type SSEStreamingApi } from 'hono/streaming';
import {
  AIRequestSchema,
  ChatRequestSchema,
  IdeaRequestSchema,
  minIdeaLength,
  publicBoard,
  cheapGapChecks,
  graphToText,
  type AIErrorCode,
  type AIStreamEventName,
  type AIStreamEvents,
  type BoardGraph,
  SHARE_ID_RE,
  SHARED_LIMITS,
} from '@sketchmind/shared';
import { memoryBoardStore, type BoardStore } from './boards';
import { createSketchmindMcp } from './mcp';
import { hashKey, ResultCache } from './cache';
import type { ServerConfig } from './config';
import { InvalidOutputError, runFindGaps } from './findGaps';
import { RateLimiter } from './middleware/rateLimit';
import { PROMPTS } from './prompts';
import { chatSystem, trimHistory } from './prompts/chat';
import { ideaMindMapSystem, ideaPlanSystem, ideaQuestionsSystem, ideaUser } from './prompts/idea';
import {
  AllProvidersFailedError,
  AllRateLimitedError,
  generateWithFallback,
  type AIProvider,
} from './providers';

export interface AppDeps {
  config: ServerConfig;
  providers: AIProvider[];
  /** Client IP from the runtime adapter (Node, Workers, ...). */
  getIp?: (c: Context) => string | undefined;
  log?: (msg: string) => void;
  /** Shared flow boards (made through the MCP). Defaults to memory, for dev and tests. */
  boards?: BoardStore;
}

const send = <K extends AIStreamEventName>(
  stream: SSEStreamingApi,
  event: K,
  data: AIStreamEvents[K],
) => stream.writeSSE({ event, data: JSON.stringify(data) });

const errorBody = (code: AIErrorCode, message: string, retryAfterSeconds?: number) => ({
  error: { code, message, ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}) },
});

const friendlyWait = (s: number) =>
  s > 3600 ? 'tomorrow' : s > 90 ? `in about ${Math.ceil(s / 60)} minutes` : 'in a minute';

/** Characters of earlier chat turns sent along with a question (on top of the board itself). */
const CHAT_HISTORY_CHARS = 24_000;

const isEmpty = (g: BoardGraph) => g.nodes.length === 0 && g.dangling.length === 0;

export function createApp({
  config,
  providers,
  getIp,
  log = console.log,
  boards = memoryBoardStore(),
}: AppDeps) {
  const app = new Hono();
  const limiter = new RateLimiter(config.rateLimitPerMinute, config.rateLimitPerDay);
  const cache = new ResultCache(config.cacheTtlSeconds * 1000);

  app.use(
    '/api/*',
    cors({
      origin: (origin) =>
        config.corsOrigins.includes(origin) || config.corsOrigins.includes('*') ? origin : null,
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['content-type'],
      maxAge: 600,
    }),
  );

  app.get('/api/health', (c) =>
    c.json({ ok: true, providers: providers.map((p) => ({ name: p.name, model: p.model })) }),
  );

  const jsonLimit = bodyLimit({
    maxSize: 512 * 1024,
    onError: (c) =>
      c.json(errorBody('too_large', 'That selection is too big to send. Try selecting less.'), 413),
  });

  async function readJson(c: Context): Promise<{ ok: true; json: unknown } | { ok: false }> {
    try {
      return { ok: true, json: await c.req.json() };
    } catch {
      return { ok: false };
    }
  }

  /** Size checks on the graph; returns an error response, or the graph as text. */
  function graphTextOrError(c: Context, graph: BoardGraph) {
    if (graph.nodes.length > config.maxNodes) {
      return {
        error: c.json(
          errorBody(
            'too_large',
            `That's ${graph.nodes.length} items; the limit is ${config.maxNodes}. Try selecting a smaller part.`,
          ),
          413,
        ),
      };
    }
    const graphText = graphToText(graph);
    if (graphText.length > config.maxChars) {
      return {
        error: c.json(
          errorBody(
            'too_large',
            'There is too much text in that selection. Try selecting a smaller part.',
          ),
          413,
        ),
      };
    }
    return { graphText };
  }

  /** Rate limit by client IP and make sure a provider exists; returns an error response or null. */
  function guardCall(c: Context) {
    const forwarded = config.trustProxy
      ? (c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim())
      : undefined;
    const ip = forwarded || getIp?.(c) || 'unknown';
    const rl = limiter.hit(ip);
    if (!rl.ok) {
      c.header('retry-after', String(rl.retryAfterSeconds));
      return c.json(
        errorBody(
          'rate_limited',
          `Rate limit reached (${rl.scope === 'day' ? 'daily' : 'per-minute'} limit). Try again ${friendlyWait(rl.retryAfterSeconds)}.`,
          rl.retryAfterSeconds,
        ),
        429,
      );
    }
    if (providers.length === 0) {
      return c.json(
        errorBody(
          'no_provider',
          'No AI provider is set up on the server yet. Add an API key to apps/server/.env (see README).',
        ),
        503,
      );
    }
    return null;
  }

  /** Turn a failure inside a stream into a friendly `error` event. */
  async function sendFailure(stream: SSEStreamingApi, e: unknown, tag: string) {
    if (stream.aborted) return;
    if (e instanceof AllRateLimitedError) {
      await send(stream, 'error', {
        code: 'rate_limited',
        message: `The free AI tier is busy right now (rate limit reached). Try again ${friendlyWait(e.retryAfterSeconds ?? 60)}.`,
        retryAfterSeconds: e.retryAfterSeconds ?? 60,
      });
    } else if (e instanceof InvalidOutputError) {
      log(`[${tag}] ${e.message}`);
      await send(stream, 'error', {
        code: 'invalid_output',
        message:
          "The AI's answer came back garbled twice. The instant checks above still apply; try again in a moment.",
      });
    } else {
      log(
        `[${tag}] request failed: ${e instanceof AllProvidersFailedError ? e.failures.join(' | ') : (e as Error).message}`,
      );
      await send(stream, 'error', {
        code: 'provider_failed',
        message: 'The AI service is not answering right now. Try again in a bit.',
      });
    }
  }

  app.post('/api/ai', jsonLimit, async (c) => {
    const body = await readJson(c);
    if (!body.ok) return c.json(errorBody('bad_request', 'Request body must be JSON.'), 400);
    const parsed = AIRequestSchema.safeParse(body.json);
    if (!parsed.success) {
      return c.json(errorBody('bad_request', 'Request did not match the expected shape.'), 400);
    }
    const { action, mode, graph } = parsed.data;

    if (isEmpty(graph)) {
      return c.json(errorBody('bad_request', 'There is nothing on the board to look at yet.'), 400);
    }
    const sized = graphTextOrError(c, graph);
    if (sized.error) return sized.error;
    const { graphText } = sized;

    const key = await hashKey(action, mode, graphText);
    const cached = cache.get(key);
    if (!cached) {
      const blocked = guardCall(c);
      if (blocked) return blocked;
    }

    const prompt = PROMPTS[action];
    const checks = action === 'find_gaps' ? cheapGapChecks(graph) : [];
    const ctx = {
      graphText,
      mode,
      knownIssues: checks
        .map((i) => `- ${i.type} at ${i.nodeIds.join(', ')}: ${i.message}`)
        .join('\n'),
    };
    const req = {
      system: prompt.system(ctx),
      messages: [{ role: 'user' as const, content: prompt.user(ctx) }],
      signal: c.req.raw.signal,
    };
    const chainOpts = { timeoutMs: config.timeoutMs, hedgeMs: config.hedgeMs, log };

    return streamSSE(c, async (stream) => {
      try {
        if (cached) {
          await send(stream, 'meta', {
            provider: cached.provider,
            model: cached.model,
            cached: true,
          });
          if (action === 'find_gaps')
            await send(stream, 'result', cached.result as AIStreamEvents['result']);
          else await send(stream, 'delta', { text: cached.text });
          await send(stream, 'done', {});
          return;
        }

        if (action === 'find_gaps') {
          const { result, provider, raw } = await runFindGaps(providers, req, {
            ...chainOpts,
            onRetry: () => void send(stream, 'status', { message: 'Tidying up the AI reply…' }),
          });
          await send(stream, 'meta', { provider: provider.name, model: provider.model });
          await send(stream, 'result', result);
          cache.set(key, { provider: provider.name, model: provider.model, text: raw, result });
        } else {
          const { provider, stream: tokens } = await generateWithFallback(
            providers,
            req,
            chainOpts,
          );
          await send(stream, 'meta', { provider: provider.name, model: provider.model });
          let text = '';
          for await (const t of tokens) {
            if (stream.aborted) return;
            text += t;
            await send(stream, 'delta', { text: t });
          }
          if (text.trim()) cache.set(key, { provider: provider.name, model: provider.model, text });
        }
        await send(stream, 'done', {});
      } catch (e) {
        await sendFailure(stream, e, 'ai');
      }
    });
  });

  app.post('/api/chat', jsonLimit, async (c) => {
    const body = await readJson(c);
    if (!body.ok) return c.json(errorBody('bad_request', 'Request body must be JSON.'), 400);
    const parsed = ChatRequestSchema.safeParse(body.json);
    if (!parsed.success) {
      return c.json(errorBody('bad_request', 'Request did not match the expected shape.'), 400);
    }
    const { mode, graph, messages, boardName, memories, remember } = parsed.data;

    let graphText = '(The board is empty. Nothing has been drawn yet.)';
    if (!isEmpty(graph)) {
      const sized = graphTextOrError(c, graph);
      if (sized.error) return sized.error;
      graphText = sized.graphText;
    }
    const blocked = guardCall(c);
    if (blocked) return blocked;

    const req = {
      system: chatSystem({
        graphText,
        mode,
        wholeBoard: graph.wholeBoard,
        boardName,
        memories,
        remember,
      }),
      messages: trimHistory(messages, CHAT_HISTORY_CHARS),
      signal: c.req.raw.signal,
    };

    return streamSSE(c, async (stream) => {
      try {
        const { provider, stream: tokens } = await generateWithFallback(providers, req, {
          timeoutMs: config.timeoutMs,
          hedgeMs: config.hedgeMs,
          log,
        });
        await send(stream, 'meta', { provider: provider.name, model: provider.model });
        for await (const t of tokens) {
          if (stream.aborted) return;
          await send(stream, 'delta', { text: t });
        }
        await send(stream, 'done', {});
      } catch (e) {
        await sendFailure(stream, e, 'chat');
      }
    });
  });

  app.post('/api/idea', jsonLimit, async (c) => {
    const body = await readJson(c);
    if (!body.ok) return c.json(errorBody('bad_request', 'Request body must be JSON.'), 400);
    const parsed = IdeaRequestSchema.safeParse(body.json);
    if (!parsed.success) {
      return c.json(
        errorBody('bad_request', 'Describe your idea in a sentence or two first.'),
        400,
      );
    }
    const { step, kind, mode, memories } = parsed.data;
    if (parsed.data.idea.length < minIdeaLength(kind)) {
      return c.json(
        errorBody('bad_request', 'Describe your idea in a sentence or two first.'),
        400,
      );
    }
    const blocked = guardCall(c);
    if (blocked) return blocked;

    const req = {
      system:
        kind === 'mindmap'
          ? ideaMindMapSystem(mode, memories)
          : step === 'questions'
            ? ideaQuestionsSystem(mode, memories)
            : ideaPlanSystem(mode, memories),
      messages: [{ role: 'user' as const, content: ideaUser(parsed.data) }],
      signal: c.req.raw.signal,
    };
    return streamSSE(c, async (stream) => {
      try {
        const { provider, stream: tokens } = await generateWithFallback(providers, req, {
          timeoutMs: config.timeoutMs,
          hedgeMs: config.hedgeMs,
          log,
        });
        await send(stream, 'meta', { provider: provider.name, model: provider.model });
        for await (const t of tokens) {
          if (stream.aborted) return;
          await send(stream, 'delta', { text: t });
        }
        await send(stream, 'done', {});
      } catch (e) {
        await sendFailure(stream, e, 'idea');
      }
    });
  });

  // Shared flow boards: opening /b/<id> in the app reads the board from here.
  app.get('/api/boards/:id', async (c) => {
    const id = c.req.param('id');
    const board = SHARE_ID_RE.test(id) ? await boards.get(id).catch(() => null) : null;
    if (!board)
      return c.json(errorBody('not_found', 'This board link has expired or does not exist.'), 404);
    // Opening a link restarts its clock, so boards people use never expire.
    const now = Date.now();
    if (now - (board.refreshedAt ?? board.createdAt) > SHARED_LIMITS.refreshDays * 86_400_000) {
      await boards
        .put({ ...board, refreshedAt: now }, SHARED_LIMITS.ttlDays * 86_400)
        .catch((e: Error) => log(`[boards] refresh failed: ${e.message}`));
    }
    // Short cache: the assistant can change a board, and the app checks back for that.
    c.header('cache-control', 'private, no-cache');
    return c.json(publicBoard(board));
  });

  // The Sketchmind MCP: AI assistants (Claude, ChatGPT, ...) call it to turn a plan into a board link.
  const mcpLimiter = new RateLimiter(config.mcpRateLimitPerMinute, config.mcpRateLimitPerDay);
  const mcp = createSketchmindMcp({
    boards,
    publicUrl: config.publicUrl,
    log,
    limit: (req) => {
      const ip =
        (config.trustProxy &&
          (req?.headers.get('cf-connecting-ip') ??
            req?.headers.get('x-forwarded-for')?.split(',')[0]?.trim())) ||
        'unknown';
      const rl = mcpLimiter.hit(ip);
      return rl.ok ? 0 : rl.retryAfterSeconds;
    },
  });
  app.all('/mcp', (c) => {
    // Browsers send Origin; assistants' servers don't. Only our own pages may call from a browser.
    const origin = c.req.header('origin');
    if (origin && origin !== new URL(c.req.url).origin && !config.corsOrigins.includes(origin))
      return c.json(
        { jsonrpc: '2.0', error: { code: -32000, message: 'Origin not allowed.' } },
        403,
      );
    return mcp.fetch(c.req.raw);
  });

  return app;
}
