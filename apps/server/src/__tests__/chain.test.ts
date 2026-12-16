import { describe, expect, it } from 'vitest';
import {
  AllProvidersFailedError,
  AllRateLimitedError,
  collect,
  generateWithFallback,
} from '../providers';
import { fakeProvider } from './helpers';

const req = { system: 's', messages: [{ role: 'user' as const, content: 'hi' }] };
const opts = { timeoutMs: 200 };

describe('generateWithFallback', () => {
  it('uses the first provider when it works', async () => {
    const a = fakeProvider('a', [{ reply: ['Hel', 'lo'] }]);
    const b = fakeProvider('b', [{ reply: 'nope' }]);
    const r = await generateWithFallback([a, b], req, opts);
    expect(r.provider.name).toBe('a');
    expect(await collect(r.stream)).toBe('Hello');
    expect(b.calls).toHaveLength(0);
  });

  it('falls back on a 429', async () => {
    const a = fakeProvider('a', [{ error: 429 }]);
    const b = fakeProvider('b', [{ reply: 'from b' }]);
    const r = await generateWithFallback([a, b], req, opts);
    expect(r.provider.name).toBe('b');
    expect(await collect(r.stream)).toBe('from b');
  });

  it('falls back on a thrown error and on a 500', async () => {
    const a = fakeProvider('a', [{ error: 'network down' }]);
    const b = fakeProvider('b', [{ error: 500 }]);
    const c = fakeProvider('c', [{ reply: 'ok' }]);
    const logs: string[] = [];
    const r = await generateWithFallback([a, b, c], req, { ...opts, log: (m) => logs.push(m) });
    expect(r.provider.name).toBe('c');
    expect(logs.some((l) => l.includes('answered by c'))).toBe(true);
  });

  it('falls back on a timeout before the first token', async () => {
    const a = fakeProvider('a', [{ hang: true }]);
    const b = fakeProvider('b', [{ reply: 'fast' }]);
    const r = await generateWithFallback([a, b], req, { timeoutMs: 30 });
    expect(r.provider.name).toBe('b');
    // The slow provider's request was cancelled.
    expect(a.calls[0]!.signal?.aborted).toBe(true);
  });

  it('falls back on an empty reply', async () => {
    const a = fakeProvider('a', [{ reply: [] }]);
    const b = fakeProvider('b', [{ reply: 'something' }]);
    expect((await generateWithFallback([a, b], req, opts)).provider.name).toBe('b');
  });

  it('reports all-rate-limited separately, with the shortest retry-after', async () => {
    const a = fakeProvider('a', [{ error: 429, retryAfter: 30 }]);
    const b = fakeProvider('b', [{ error: 429, retryAfter: 10 }]);
    const err = await generateWithFallback([a, b], req, opts).catch((e) => e);
    expect(err).toBeInstanceOf(AllRateLimitedError);
    expect(err.retryAfterSeconds).toBe(10);
  });

  it('reports a general failure when providers fail for mixed reasons', async () => {
    const a = fakeProvider('a', [{ error: 429 }]);
    const b = fakeProvider('b', [{ error: 500 }]);
    const err = await generateWithFallback([a, b], req, opts).catch((e) => e);
    expect(err).toBeInstanceOf(AllProvidersFailedError);
    expect(err.failures).toHaveLength(2);
  });

  it('fails cleanly with no providers', async () => {
    await expect(generateWithFallback([], req, opts)).rejects.toBeInstanceOf(
      AllProvidersFailedError,
    );
  });
});

describe('head start (hedging)', () => {
  const hedged = { timeoutMs: 1000, hedgeMs: 40 };

  it('does not ask the next provider when the first answers within its head start', async () => {
    const a = fakeProvider('a', [{ reply: 'fast', delayMs: 5 }]);
    const b = fakeProvider('b', [{ reply: 'b' }]);
    const r = await generateWithFallback([a, b], req, hedged);
    expect(r.provider.name).toBe('a');
    expect(await collect(r.stream)).toBe('fast');
    expect(b.calls).toHaveLength(0);
  });

  it('also asks the next provider when the first is slow, and uses whichever answers first', async () => {
    const a = fakeProvider('a', [{ reply: 'slow', delayMs: 400 }]);
    const b = fakeProvider('b', [{ reply: 'quick' }]);
    const t0 = Date.now();
    const r = await generateWithFallback([a, b], req, hedged);
    expect(r.provider.name).toBe('b');
    expect(await collect(r.stream)).toBe('quick');
    expect(Date.now() - t0).toBeLessThan(300);
    // The slow one was cancelled.
    expect(a.calls[0]!.signal?.aborted).toBe(true);
  });

  it('keeps the first provider if it answers before the hedge does', async () => {
    const a = fakeProvider('a', [{ reply: 'a', delayMs: 60 }]);
    const b = fakeProvider('b', [{ reply: 'b', delayMs: 300 }]);
    const r = await generateWithFallback([a, b], req, hedged);
    expect(r.provider.name).toBe('a');
    expect(b.calls).toHaveLength(1);
    expect(b.calls[0]!.signal?.aborted).toBe(true);
  });

  it('moves on straight away when a provider fails, without waiting for the head start', async () => {
    const a = fakeProvider('a', [{ error: 500 }]);
    const b = fakeProvider('b', [{ reply: 'ok' }]);
    const r = await generateWithFallback([a, b], req, { timeoutMs: 1000, hedgeMs: 5000 });
    expect(r.provider.name).toBe('b');
  });

  it('still reports failure when every provider fails', async () => {
    const a = fakeProvider('a', [{ hang: true }]);
    const b = fakeProvider('b', [{ error: 500 }]);
    await expect(
      generateWithFallback([a, b], req, { timeoutMs: 100, hedgeMs: 20 }),
    ).rejects.toBeInstanceOf(AllProvidersFailedError);
  });
});
