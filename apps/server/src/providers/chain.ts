import { ProviderError, type AIProvider, type GenerateRequest } from './types';

export interface ChainResult {
  provider: AIProvider;
  stream: AsyncIterable<string>;
}

export interface ChainOptions {
  /** Max wait for the first token, and between tokens. */
  timeoutMs: number;
  /**
   * Head start: if the current provider hasn't started answering after this many ms,
   * also ask the next one, and use whichever answers first. 0 = strictly one at a time.
   */
  hedgeMs?: number;
  log?: (msg: string) => void;
}

/** Every provider failed, and all of them because of rate limits. */
export class AllRateLimitedError extends Error {
  constructor(readonly retryAfterSeconds?: number) {
    super('All AI providers are rate limited.');
    this.name = 'AllRateLimitedError';
  }
}

export class AllProvidersFailedError extends Error {
  constructor(readonly failures: string[]) {
    super(`All AI providers failed: ${failures.join(' | ')}`);
    this.name = 'AllProvidersFailedError';
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, provider: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ProviderError(`Timed out after ${ms} ms`, provider)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * Try providers in order. A provider counts as answering once it yields its
 * first token; errors, timeouts and 429s before that move on to the next one.
 *
 * With `hedgeMs`, a slow provider doesn't hold things up: once it has had its
 * head start, the next provider is asked too, and the first to answer wins.
 * The others are cancelled. After the first token, the stream is committed to
 * the winning provider.
 */
export function generateWithFallback(
  providers: AIProvider[],
  req: GenerateRequest,
  opts: ChainOptions,
): Promise<ChainResult> {
  const failures: string[] = [];
  let rateLimited = 0;
  let retryAfter: number | undefined;
  const hedgeMs = opts.hedgeMs ?? 0;

  return new Promise<ChainResult>((resolve, reject) => {
    let next = 0;
    let running = 0;
    let settled = false;
    let hedgeTimer: ReturnType<typeof setTimeout> | undefined;
    const controllers = new Set<AbortController>();

    const stopAll = (keep?: AbortController) => {
      clearTimeout(hedgeTimer);
      req.signal?.removeEventListener('abort', onRequestAbort);
      for (const c of controllers) if (c !== keep) c.abort();
    };

    function onRequestAbort() {
      if (settled) return;
      settled = true;
      stopAll();
      reject(new Error('Request aborted'));
    }

    const giveUp = () => {
      settled = true;
      stopAll();
      if (providers.length && rateLimited === providers.length)
        reject(new AllRateLimitedError(retryAfter));
      else reject(new AllProvidersFailedError(failures));
    };

    const scheduleHedge = (current: AIProvider) => {
      clearTimeout(hedgeTimer);
      if (hedgeMs <= 0 || next >= providers.length) return;
      hedgeTimer = setTimeout(() => {
        if (settled) return;
        opts.log?.(
          `[ai] ${current.name} (${current.model}) is slow to start, also asking ${providers[next]!.name} (${providers[next]!.model})`,
        );
        launch();
      }, hedgeMs);
    };

    const launch = () => {
      if (settled || next >= providers.length) return;
      const provider = providers[next++]!;
      running++;
      const controller = new AbortController();
      controllers.add(controller);
      const stream = provider.generate({
        ...req,
        signal: controller.signal,
        ...(provider.supportsImages ? {} : { images: [] }),
      });
      const iterator = stream[Symbol.asyncIterator]();
      scheduleHedge(provider);

      withTimeout(iterator.next(), opts.timeoutMs, provider.name)
        .then((first) => {
          if (first.done) throw new ProviderError('Empty response', provider.name);
          if (settled) {
            controller.abort();
            return;
          }
          settled = true;
          stopAll(controller);
          const onAbort = () => controller.abort();
          req.signal?.addEventListener('abort', onAbort);
          opts.log?.(`[ai] answered by ${provider.name} (${provider.model})`);
          resolve({
            provider,
            stream: (async function* () {
              try {
                yield first.value;
                while (true) {
                  const step = await withTimeout(iterator.next(), opts.timeoutMs, provider.name);
                  if (step.done) return;
                  yield step.value;
                }
              } finally {
                req.signal?.removeEventListener('abort', onAbort);
                controller.abort();
              }
            })(),
          });
        })
        .catch((e: unknown) => {
          controller.abort();
          controllers.delete(controller);
          running--;
          if (settled) return;
          const err =
            e instanceof ProviderError ? e : new ProviderError((e as Error).message, provider.name);
          if (err.isRateLimit) {
            rateLimited++;
            if (err.retryAfterSeconds !== undefined) {
              retryAfter = Math.min(retryAfter ?? Infinity, err.retryAfterSeconds);
            }
          }
          failures.push(`${provider.name} (${provider.model}): ${err.message}`);
          opts.log?.(
            `[ai] ${provider.name} (${provider.model}) failed, trying next: ${err.message}`,
          );
          if (next < providers.length) launch();
          else if (running === 0) giveUp();
        });
    };

    if (req.signal?.aborted) return reject(new Error('Request aborted'));
    req.signal?.addEventListener('abort', onRequestAbort);
    if (!providers.length) return giveUp();
    launch();
  });
}

/** Collect a whole stream into one string. */
export async function collect(stream: AsyncIterable<string>): Promise<string> {
  let out = '';
  for await (const chunk of stream) out += chunk;
  return out;
}
