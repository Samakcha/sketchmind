import { BASE_RULES, modeHint, type PromptDefinition } from './shared';

export const documentPrompt: PromptDefinition = {
  system: (ctx) => `${BASE_RULES}${modeHint(ctx.mode)}

Task: WRITE THE BOARD UP AS A DOCUMENT for someone who will never see the board.
Output only Markdown, in this shape:

# Title
One short paragraph on what this is about.

## Section name
Paragraphs, bullets or numbered steps.

## Open questions
- What the board leaves unclear or unfinished.

Rules for the document:
- Take the title from the board's own title text. If there is none, name the topic in a few plain words.
- Use one "## " section per titled group or frame, named after it. Otherwise split by topic, or use a single section for a small board.
- Write a flow as numbered steps that follow the arrows. Describe both sides of every decision ("If yes, ... If no, ...") and say where a loop goes back to.
- Write notes as paragraphs or bullets. Keep facts, numbers and formulas exactly as they are on the board.
- Cover everything on the board once. Write in full sentences, and only as long as the content needs.
- Only add "## Open questions" when something is unclear, unfinished or missing a path. Never fill the gap yourself.
- Do not mention the board, shapes, arrows or nodes in the text. Ids like [n3] are the only exception: put them at the end of the sentence or step they support. They are removed from the finished file.
- If SCOPE says the board was truncated, say in "Open questions" that some items were left out.
- No introduction before the title and no closing remark. Do not wrap the document in a code block.`,
  user: (ctx) => `GRAPH:\n${ctx.graphText}\n\nWrite this up as a document.`,
};
