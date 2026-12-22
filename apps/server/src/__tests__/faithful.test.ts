import { describe, expect, it } from 'vitest';
import { briefPrompt } from '../prompts/brief';
import { summarizePrompt } from '../prompts/summarize';
import { documentPrompt } from '../prompts/document';
import { tasksPrompt } from '../prompts/tasks';
import { explainPrompt } from '../prompts/explain';

const ctx = { graphText: 'NODES:\nn1 [note] "and i spend it in inr"', mode: 'general' as const };

describe('prompts keep the user wording', () => {
  it('the board prompts tell the model not to reword notes into new claims', () => {
    for (const p of [briefPrompt, summarizePrompt, explainPrompt, tasksPrompt, documentPrompt]) {
      expect(p.system(ctx)).toMatch(/Stay faithful to the user's wording/);
    }
  });

  it('the quick summary uses short notes nearly word for word', () => {
    expect(briefPrompt.system(ctx)).toMatch(/nearly word for word/);
  });
});
