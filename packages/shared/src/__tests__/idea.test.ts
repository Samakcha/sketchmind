import { describe, expect, it } from 'vitest';
import { parseQuestions, splitPlan } from '../idea';

describe('idea → flow', () => {
  it('reads the questions, even wrapped in a code fence', () => {
    expect(parseQuestions('```json\n{"questions": ["Who is it for?", "Budget?"]}\n```')).toEqual([
      'Who is it for?',
      'Budget?',
    ]);
    expect(parseQuestions('{"questions": []}')).toEqual([]);
    expect(parseQuestions('no idea')).toEqual([]);
    expect(parseQuestions('{"questions": ["a","b","c","d"]}')).toHaveLength(3);
  });

  it('separates the steps from the flowchart', () => {
    const raw =
      '# Plan\n\n1. Validate\n2. Build\n\n```mermaid\nflowchart TD\n  A[Validate] --> B[Build]\n```\n';
    expect(splitPlan(raw)).toEqual({
      text: '# Plan\n\n1. Validate\n2. Build',
      mermaid: 'flowchart TD\n  A[Validate] --> B[Build]',
    });
    expect(splitPlan('just text').mermaid).toBeNull();
  });
});
