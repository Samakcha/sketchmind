import { ISSUE_TYPES } from '@sketchmind/shared';
import { BASE_RULES, modeHint, type PromptDefinition } from './shared';

export const findGapsPrompt: PromptDefinition = {
  jsonMode: true,
  system: (ctx) => `${BASE_RULES}${modeHint(ctx.mode)}

Task: FIND GAPS AND PROBLEMS in the diagram.
Look for meaning-based problems: missing branches or states, steps in the wrong order, unclear or vague labels, duplicate steps, missing error or retry paths, contradictions, and anything a reviewer would question.
Code checks have already found the structural issues listed under ALREADY FOUND. Do not repeat them; add only new issues.
Return between 0 and 8 issues. If the diagram is fine, return an empty list.

Reply with ONLY a JSON object, no prose and no code fences, in exactly this shape:
{
  "issues": [
    {
      "type": one of ${ISSUE_TYPES.map((t) => `"${t}"`).join(' | ')},
      "severity": "high" | "medium" | "low",
      "message": "One sentence naming the node by its label, e.g. The decision 'Payment OK?' has no path for 'no'.",
      "nodeIds": ["n7"],
      "suggestion": "One short sentence on how to fix it."
    }
  ],
  "overall": "One sentence on the overall health of the diagram."
}
nodeIds must be short ids from the graph (n*, or a* for dangling arrows).`,
  user: (ctx) =>
    `GRAPH:\n${ctx.graphText}\n\nALREADY FOUND:\n${ctx.knownIssues || '(nothing)'}\n\nReturn the JSON.`,
};
