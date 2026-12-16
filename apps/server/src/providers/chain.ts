import { ProviderError, type AIProvider, type GenerateRequest } from './types';

export interface ChainResult {
  provider: AIProvider;
  stream: AsyncIterable<string>;
}

export interface ChainOptions {
  /** Max wait for the first token, and between tokens. */
  timeoutMs: number;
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
 * After the first token, the stream is committed to that provider.
 */
export async function generateWithFallback(
  providers: AIProvider[],
  req: GenerateRequest,
  opts: ChainOptions,
): Promise<ChainResult> {
  const failures: string[] = [];
  let rateLimited = 0;
  let retryAfter: number | undefined;

  for (const provider of providers) {
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    req.signal?.addEventListener('abort', onAbort);
    const stream = provider.generate({
      ...req,
      signal: controller.signal,
      ...(provider.supportsImages ? {} : { images: [] }),
    });
    const iterator = stream[Symbol.asyncIterator]();
    try {
      const first = await withTimeout(iterator.next(), opts.timeoutMs, provider.name);
      if (first.done) throw new ProviderError('Empty response', provider.name);
      opts.log?.(`[ai] answered by ${provider.name} (${provider.model})`);
      return {
        provider,
        stream: (async function* () {
          try {
            yield first.value;
            while (true) {
              const next = await withTimeout(iterator.next(), opts.timeoutMs, provider.name);
              if (next.done) return;
              yield next.value;
            }
          } finally {
            req.signal?.removeEventListener('abort', onAbort);
            controller.abort();
          }
        })(),
      };
    } catch (e) {
      controller.abort();
      req.signal?.removeEventListener('abort', onAbort);
      if (req.signal?.aborted) throw e;
      const err =
        e instanceof ProviderError ? e : new ProviderError((e as Error).message, provider.name);
      if (err.isRateLimit) {
        rateLimited++;
        if (err.retryAfterSeconds !== undefined) {
          retryAfter = Math.min(retryAfter ?? Infinity, err.retryAfterSeconds);
        }
      }
      failures.push(`${provider.name}: ${err.message}`);
      opts.log?.(`[ai] ${provider.name} failed, trying next: ${err.message}`);
    }
  }

  if (providers.length && rateLimited === providers.length)
    throw new AllRateLimitedError(retryAfter);
  throw new AllProvidersFailedError(failures);
}

/** Collect a whole stream into one string. */
export async function collect(stream: AsyncIterable<string>): Promise<string> {
  let out = '';
  for await (const chunk of stream) out += chunk;
  return out;
}
