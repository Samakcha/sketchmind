import { describe, expect, it } from 'vitest';
import { parseFindGaps } from '../schemas';
import { createSSEParser } from '../sse';

const valid = {
  issues: [
    {
      type: 'dead_end',
      severity: 'medium',
      message: 'Stops.',
      nodeIds: ['n3'],
      suggestion: 'Add a step.',
    },
  ],
  overall: 'Mostly fine.',
};

describe('parseFindGaps', () => {
  it('accepts valid JSON', () => {
    const r = parseFindGaps(JSON.stringify(valid));
    expect(r.ok && r.value.issues[0]!.type).toBe('dead_end');
  });

  it('accepts JSON in code fences with prose around it', () => {
    const r = parseFindGaps(`Here you go:\n\`\`\`json\n${JSON.stringify(valid)}\n\`\`\`\nThanks`);
    expect(r.ok).toBe(true);
  });

  it('defaults missing nodeIds to []', () => {
    const r = parseFindGaps(
      JSON.stringify({ issues: [{ type: 'other', severity: 'low', message: 'x' }], overall: 'ok' }),
    );
    expect(r.ok && r.value.issues[0]!.nodeIds).toEqual([]);
  });

  it('rejects broken JSON and wrong shapes with a useful error', () => {
    const broken = parseFindGaps('{"issues": [');
    expect(broken.ok).toBe(false);
    const wrong = parseFindGaps(
      JSON.stringify({ issues: [{ type: 'nope', severity: 'high', message: 'x' }] }),
    );
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.error).toMatch(/issues\.0\.type|overall/);
  });
});

describe('createSSEParser', () => {
  it('parses events split across chunks', () => {
    const p = createSSEParser();
    expect(p.push('event: meta\ndata: {"provider":')).toEqual([]);
    expect(p.push('"gemini"}\n\nevent: delta\ndata: {"text":"hi"}\n\n: ping\n\n')).toEqual([
      { event: 'meta', data: '{"provider":"gemini"}' },
      { event: 'delta', data: '{"text":"hi"}' },
    ]);
  });
});
