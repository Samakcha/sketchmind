import { describe, expect, it, vi } from 'vitest';

// canvasOps imports Excalidraw, which needs a browser; the text helpers don't.
vi.mock('@excalidraw/excalidraw', () => ({}));
const { markdownToPlain, wrapText } = await import('../canvas/canvasOps');

describe('markdownToPlain', () => {
  it('strips markdown and node refs for a board note', () => {
    const md = '**TL;DR:** Users log in.\n\n- Opens app [n1]\n- Checks *account* [n2]\n## Next';
    expect(markdownToPlain(md)).toBe('TL;DR: Users log in.\n\n• Opens app\n• Checks account\nNext');
  });
});

describe('wrapText', () => {
  it('wraps long lines and indents wrapped bullets', () => {
    const out = wrapText('• one two three four five six', 12);
    expect(out).toBe('• one two\n  three four\n  five six');
  });
});
