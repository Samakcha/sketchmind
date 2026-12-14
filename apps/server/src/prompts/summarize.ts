import { BASE_RULES, modeHint, type PromptDefinition } from './shared';

export const summarizePrompt: PromptDefinition = {
  system: (ctx) => `${BASE_RULES}${modeHint(ctx.mode)}

Task: SUMMARIZE the selection.
Output exactly this Markdown shape:
**TL;DR:** one line.

- 3 to 6 bullets covering the main ideas or the main path of the flow, citing node ids like [n2] where useful.

If the graph contains groups or frames, let the bullets follow those sections.`,
  user: (ctx) => `GRAPH:\n${ctx.graphText}\n\nSummarize this.`,
};
