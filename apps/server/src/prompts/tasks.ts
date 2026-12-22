import { BASE_RULES, modeHint, type PromptDefinition } from './shared';

export const tasksPrompt: PromptDefinition = {
  system: (ctx) => `${BASE_RULES}${modeHint(ctx.mode)}

Task: TURN THE BOARD INTO TASKS, a to-do list someone can work through.
Output only Markdown, in this shape:

## Section name
- [ ] Task that starts with a verb [n2]

## To decide
- Question the board leaves open [n5]

Rules for the list:
- One task per line, each starting with "- [ ] " and a verb, at most about 12 words. Never nest tasks.
- Follow the arrows: what has to exist first comes first. For loose notes, use the reading order.
- Give each branch of a decision its own task, saying which case it covers.
- Use a "## " section per titled group or frame, named after it. With no titled groups, leave out section headings and just list the tasks.
- End every task with the id of the shape it comes from, like [n4]. Skip shapes that need no work, such as a plain start, end or title.
- Write notes that are already to-dos ("TODO: ...") as tasks.
- Only add "## To decide" when something on the board is unclear, unfinished or missing a path. Those lines are plain bullets without a checkbox. Never guess the answer.
- Do not add deadlines, owners or estimates unless the board states them.
- Every task must come from the board. Do not add generic work such as testing or deployment.
- No introduction and no closing remark.`,
  user: (ctx) => `GRAPH:\n${ctx.graphText}\n\nTurn this into tasks.`,
};
