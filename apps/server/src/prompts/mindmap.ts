import { MINDMAP_LIMITS } from '@sketchmind/shared';

/** What makes a good mind map. Shared by the mind map dialog and the chat. */
export const MINDMAP_RULES = `- center: the topic in 1 to 4 words.
- 3 to ${MINDMAP_LIMITS.maxBranches - 2} branches: the main parts, each a short label (1 to 4 words).
- Under each branch, 2 to 5 topics (short labels), and under a topic up to 3 details only where a fact or example really helps (a few words each).
- At most ${MINDMAP_LIMITS.maxNodes - 20} labels in all. Labels of at most ${MINDMAP_LIMITS.maxLabel} characters, no full sentences, no numbering.
- Style: give 3 or 4 branches a fill, each a different one of "yellow", "green", "blue", "pink", so the map is easy to scan. Use "hatch" with "color": "orange" for at most one branch that matters most or is the hardest part. Leave out color and fill otherwise.
- Be accurate; for study topics, use the terms a textbook would.`;

/** The JSON the app draws (read by parseMindMap). */
export const MINDMAP_JSON = `{"title": "...", "summary": "one sentence", "center": "...", "branches": [{"label": "...", "fill": "yellow", "topics": [{"label": "...", "details": ["..."]}]}]}`;
