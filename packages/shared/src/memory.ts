/**
 * Built-in memory: short notes the AI keeps about the user, stored in their
 * own browser. The chat sends the few that matter for a question, and the AI
 * marks new ones at the end of its answer with REMEMBER lines.
 */

export const MEMORY_LIMITS = {
  /** Memories sent with one chat request. */
  maxSent: 12,
  /** Characters in one memory. */
  maxChars: 300,
  /** New memories the AI may add in one answer. */
  maxNew: 3,
} as const;

const OPEN = '[[remember:';

/**
 * Split an answer into the text to show and the memories the AI asked to keep.
 * Works on partial text while it streams: an unfinished marker at the end is
 * hidden, never shown half-typed.
 */
export function extractMemories(text: string): { clean: string; facts: string[] } {
  const facts: string[] = [];
  let clean = text.replace(/\[\[remember:\s*([^\]]*?)\s*\]\]/gi, (_m, fact: string) => {
    const f = fact.replace(/\s+/g, ' ').trim().slice(0, MEMORY_LIMITS.maxChars);
    if (f && facts.length < MEMORY_LIMITS.maxNew && !facts.includes(f)) facts.push(f);
    return '';
  });
  // A marker still being written: hide from its first characters on.
  const lower = clean.toLowerCase();
  const start = lower.lastIndexOf('[[');
  if (start >= 0 && !lower.slice(start).includes(']]')) {
    const tail = lower.slice(start);
    if (OPEN.startsWith(tail) || tail.startsWith(OPEN)) clean = clean.slice(0, start);
  } else if (clean.endsWith('[')) {
    clean = clean.slice(0, -1);
  }
  return { clean: clean.replace(/\n{3,}/g, '\n\n').trimEnd(), facts };
}
