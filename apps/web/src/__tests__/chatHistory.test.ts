import { describe, expect, it } from 'vitest';
import { toHistory } from '../ai/useChat';
import type { StoredChatMessage } from '../boards/db';

let n = 0;
const t = (role: 'user' | 'assistant', content: string): StoredChatMessage => ({
  id: String(n++),
  role,
  content,
  createdAt: 0,
});

describe('toHistory', () => {
  it('keeps a normal back-and-forth as is', () => {
    expect(toHistory([t('user', 'a'), t('assistant', 'b'), t('user', 'c')])).toEqual([
      { role: 'user', content: 'a' },
      { role: 'assistant', content: 'b' },
      { role: 'user', content: 'c' },
    ]);
  });

  it('drops failed empty answers and joins the questions around them', () => {
    expect(toHistory([t('user', 'a'), t('assistant', '  '), t('user', 'c')])).toEqual([
      { role: 'user', content: 'a\n\nc' },
    ]);
  });

  it('stays within the message limit and starts with a question', () => {
    const many = Array.from({ length: 61 }, (_, i) => t(i % 2 ? 'assistant' : 'user', `m${i}`));
    const h = toHistory(many);
    expect(h.length).toBeLessThanOrEqual(40);
    expect(h[0]!.role).toBe('user');
    expect(h.at(-1)).toEqual({ role: 'user', content: 'm60' });
  });

  it('shortens very long turns', () => {
    const h = toHistory([t('user', 'x'.repeat(9000))]);
    expect(h[0]!.content.length).toBe(8000);
  });
});
