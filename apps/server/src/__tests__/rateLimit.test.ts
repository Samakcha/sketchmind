import { describe, expect, it } from 'vitest';
import { RateLimiter } from '../middleware/rateLimit';

describe('RateLimiter', () => {
  it('enforces per-minute and per-day windows', () => {
    let now = 0;
    const rl = new RateLimiter(2, 3, () => now);
    expect(rl.hit('a').ok).toBe(true);
    expect(rl.hit('a').ok).toBe(true);
    const blocked = rl.hit('a');
    expect(blocked).toMatchObject({ ok: false, scope: 'minute' });
    expect(blocked.retryAfterSeconds).toBe(60);
    expect(rl.hit('b').ok).toBe(true);
    now = 61_000;
    expect(rl.hit('a').ok).toBe(true);
    now = 125_000;
    expect(rl.hit('a')).toMatchObject({ ok: false, scope: 'day' });
  });
});
