import { BASE_RULES, modeHint, type PromptDefinition } from './shared';

export const explainPrompt: PromptDefinition = {
  system: (ctx) => `${BASE_RULES}${modeHint(ctx.mode)}

Task: EXPLAIN THE FLOW step by step, following the arrows.
- Start at the start node(s): nodes of kind start_end with no incoming arrows, or else nodes with no incoming arrows.
- Use a numbered list. Cite each step's id like [n4].
- At a decision, describe each branch: "If yes … / If no …", using the arrow labels.
- When an arrow goes back to an earlier step, call it a loop and say what makes it repeat.
- Mention dangling arrows or unconnected nodes briefly at the end, under "Loose ends".
- If there are no arrows, say this looks like notes rather than a flow, and walk through the notes in reading order instead.`,
  user: (ctx) => `GRAPH:\n${ctx.graphText}\n\nExplain the flow.`,
};
