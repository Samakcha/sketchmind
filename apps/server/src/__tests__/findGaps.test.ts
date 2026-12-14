import { describe, expect, it } from 'vitest';
import { InvalidOutputError, runFindGaps } from '../findGaps';
import { fakeProvider } from './helpers';

const good = JSON.stringify({
  issues: [{ type: 'missing_branch', severity: 'high', message: 'No no-path.', nodeIds: ['n2'] }],
  overall: 'Needs a branch.',
});
const req = { system: 's', messages: [{ role: 'user' as const, content: 'graph' }] };
const opts = { timeoutMs: 200 };

describe('runFindGaps', () => {
  it('returns parsed JSON on the first try', async () => {
    const p = fakeProvider('a', [{ reply: good }]);
    const r = await runFindGaps([p], req, opts);
    expect(r.result.issues[0]!.type).toBe('missing_branch');
    expect(p.calls).toHaveLength(1);
    expect(p.calls[0]!.jsonMode).toBe(true);
  });

  it('retries once with the validation error and succeeds', async () => {
    const p = fakeProvider('a', [{ reply: '{"issues": "oops"}' }, { reply: good }]);
    let retried = false;
    const r = await runFindGaps([p], req, { ...opts, onRetry: () => (retried = true) });
    expect(retried).toBe(true);
    expect(r.result.overall).toBe('Needs a branch.');
    const retryMsgs = p.calls[1]!.messages;
    expect(retryMsgs.at(-2)).toEqual({ role: 'assistant', content: '{"issues": "oops"}' });
    expect(retryMsgs.at(-1)!.content).toMatch(/not valid.*issues/s);
  });

  it('gives up after one retry', async () => {
    const p = fakeProvider('a', [{ reply: 'not json' }, { reply: 'still not json' }]);
    await expect(runFindGaps([p], req, opts)).rejects.toBeInstanceOf(InvalidOutputError);
    expect(p.calls).toHaveLength(2);
  });
});
