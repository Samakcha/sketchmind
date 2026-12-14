import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { streamSSE, type SSEStreamingApi } from 'hono/streaming';
import {
  AIRequestSchema,
  cheapGapChecks,
  graphToText,
  type AIErrorCode,
  type AIStreamEventName,
  type AIStreamEvents,
} from '@sketchmind/shared';
import { hashKey, ResultCache } from './cache';
import type { ServerConfig } from './config';
import { InvalidOutputError, runFindGaps } from './findGaps';
import { RateLimiter } from './middleware/rateLimit';
import { PROMPTS } from './prompts';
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

export function createApp({ config, providers, getIp, log = console.log }: AppDeps) {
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

  app.post(
    '/api/ai',
    bodyLimit({
      maxSize: 512 * 1024,
      onError: (c) =>
        c.json(
          errorBody('too_large', 'That selection is too big to send. Try selecting less.'),
          413,
        ),
    }),
    async (c) => {
      let json: unknown;
      try {
        json = await c.req.json();
      } catch {
        return c.json(errorBody('bad_request', 'Request body must be JSON.'), 400);
      }
      const parsed = AIRequestSchema.safeParse(json);
      if (!parsed.success) {
        return c.json(errorBody('bad_request', 'Request did not match the expected shape.'), 400);
      }
      const { action, mode, graph } = parsed.data;

      if (graph.nodes.length === 0 && graph.dangling.length === 0) {
        return c.json(
          errorBody('bad_request', 'There is nothing on the board to look at yet.'),
          400,
        );
      }
      if (graph.nodes.length > config.maxNodes) {
        return c.json(
          errorBody(
            'too_large',
            `That's ${graph.nodes.length} items; the limit is ${config.maxNodes}. Try selecting a smaller part.`,
          ),
          413,
        );
      }
      const graphText = graphToText(graph);
      if (graphText.length > config.maxChars) {
        return c.json(
          errorBody(
            'too_large',
            'There is too much text in that selection. Try selecting a smaller part.',
          ),
          413,
        );
      }

      const key = await hashKey(action, mode, graphText);
      const cached = cache.get(key);

      if (!cached) {
        const forwarded = config.trustProxy
          ? (c.req.header('cf-connecting-ip') ??
            c.req.header('x-forwarded-for')?.split(',')[0]?.trim())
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
      const chainOpts = { timeoutMs: config.timeoutMs, log };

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
            await send(stream, 'status', { message: 'Looking for deeper problems…' });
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
            if (text.trim())
              cache.set(key, { provider: provider.name, model: provider.model, text });
          }
          await send(stream, 'done', {});
        } catch (e) {
          if (stream.aborted) return;
          if (e instanceof AllRateLimitedError) {
            await send(stream, 'error', {
              code: 'rate_limited',
              message: `The free AI tier is busy right now (rate limit reached). Try again ${friendlyWait(e.retryAfterSeconds ?? 60)}.`,
              retryAfterSeconds: e.retryAfterSeconds ?? 60,
            });
          } else if (e instanceof InvalidOutputError) {
            log(`[ai] ${e.message}`);
            await send(stream, 'error', {
              code: 'invalid_output',
              message:
                "The AI's answer came back garbled twice. The instant checks above still apply; try again in a moment.",
            });
          } else {
            log(
              `[ai] request failed: ${e instanceof AllProvidersFailedError ? e.failures.join(' | ') : (e as Error).message}`,
            );
            await send(stream, 'error', {
              code: 'provider_failed',
              message: 'The AI service is not answering right now. Try again in a bit.',
            });
          }
        }
      });
    },
  );

  return app;
}
