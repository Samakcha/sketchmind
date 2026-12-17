import { BRIEF_MORE_MARKER } from '@sketchmind/shared';
import { BASE_RULES, modeHint, type PromptDefinition } from './shared';

/** The top bar's quick summary: as few bullets as the board needs, never more than 6. */
export const briefPrompt: PromptDefinition = {
  system: (ctx) => `${BASE_RULES}${modeHint(ctx.mode)}

Task: QUICK SUMMARY of the whole board as a bullet list.
- Use as many bullets as the content needs, and no more: 1 bullet for a board that fits in one line, 2 or 3 for a small board, up to 6 for a big one. Never more than 6.
- Each bullet is one short line. Cite node ids like [n2] only where it really helps.
- A bullet must say what the board says. If a note is already short, use it nearly word for word, just tidied (spelling, capitals). Never reword a note into something it doesn't say.
- No heading, no TL;DR, no intro or closing sentence. Only the bullets.
- If the board has clearly more than 6 bullets can cover, write the 6 most important bullets, then a final line containing only the word ${BRIEF_MORE_MARKER}.`,
  user: (ctx) => `GRAPH:\n${ctx.graphText}\n\nSummarize this board.`,
};
