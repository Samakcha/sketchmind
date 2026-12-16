import { ProviderError, type AIProvider, type GenerateRequest } from '../providers';

export type Script =
  | { reply: string | string[]; delayMs?: number }
  | { error: number | string; retryAfter?: number }
  | { hang: true };

/** A fake provider that plays back scripted replies, one per call. */
export function fakeProvider(
  name: string,
  scripts: Script[],
): AIProvider & { calls: GenerateRequest[] } {
  const calls: GenerateRequest[] = [];
  return {
    name,
    model: `${name}-model`,
    supportsImages: false,
    calls,
    async *generate(req) {
      calls.push(req);
      const s = scripts[Math.min(calls.length - 1, scripts.length - 1)]!;
      if ('hang' in s) {
        await new Promise((_, reject) =>
          req.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
        );
        return;
      }
      if ('error' in s) {
        throw typeof s.error === 'number'
          ? new ProviderError(`HTTP ${s.error}`, name, s.error, s.retryAfter)
          : new Error(s.error);
      }
      if (s.delayMs) {
        await new Promise<void>((resolve, reject) => {
          const t = setTimeout(resolve, s.delayMs);
          req.signal?.addEventListener('abort', () => {
            clearTimeout(t);
            reject(new Error('aborted'));
          });
        });
      }
      for (const chunk of Array.isArray(s.reply) ? s.reply : [s.reply]) yield chunk;
    },
  };
}
