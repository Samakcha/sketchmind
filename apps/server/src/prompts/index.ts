import type { AIAction } from '@sketchmind/shared';
import { briefPrompt } from './brief';
import { documentPrompt } from './document';
import { explainPrompt } from './explain';
import { findGapsPrompt } from './findGaps';
import { summarizePrompt } from './summarize';
import { tasksPrompt } from './tasks';
import type { PromptDefinition } from './shared';

export type { PromptContext, PromptDefinition } from './shared';

export const PROMPTS: Record<AIAction, PromptDefinition> = {
  summarize: summarizePrompt,
  explain: explainPrompt,
  find_gaps: findGapsPrompt,
  tasks: tasksPrompt,
  document: documentPrompt,
  brief: briefPrompt,
};
