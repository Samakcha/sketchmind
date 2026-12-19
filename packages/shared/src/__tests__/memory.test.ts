import { describe, expect, it } from 'vitest';
import { extractMemories } from '../memory';

describe('extractMemories', () => {
  it('pulls remember lines out of the answer', () => {
    const r = extractMemories('Sure, noted.\n\n[[remember: Sam is building a YC startup]]\n');
    expect(r.clean).toBe('Sure, noted.');
    expect(r.facts).toEqual(['Sam is building a YC startup']);
  });

  it('keeps at most three, without repeats', () => {
    const many = ['a', 'b', 'a', 'c', 'd'].map((f) => `[[remember: ${f}]]`).join('\n');
    expect(extractMemories(`ok\n${many}`).facts).toEqual(['a', 'b', 'c']);
  });

  it('hides a marker that is still streaming in', () => {
    expect(extractMemories('Done.\n[[rem').clean).toBe('Done.');
    expect(extractMemories('Done.\n[[remember: Sam likes sh').clean).toBe('Done.');
    expect(extractMemories('Done.\n[').clean).toBe('Done.');
  });

  it('leaves ordinary brackets alone', () => {
    expect(extractMemories('See [n3] and [[x]]').clean).toBe('See [n3] and [[x]]');
  });
});
