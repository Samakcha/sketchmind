import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { AIAction } from '@sketchmind/shared';
import { EASE } from '../ui/motion';

/** What the AI is "doing" while it works, rotated so a long wait doesn't feel stuck. */
export const THINKING_PHRASES: Record<AIAction | 'chat', string[]> = {
  summarize: ['Reading your board…', 'Picking out the main ideas…', 'Writing it up…'],
  explain: ['Finding where it starts…', 'Following the arrows…', 'Tracing each branch…'],
  find_gaps: ['Checking every branch…', 'Looking for dead ends…', 'Looking for loose arrows…'],
  chat: ['Reading your board…', 'Thinking it through…', 'Putting an answer together…'],
};

// A hand-drawn squiggle the pen keeps sketching while the AI thinks.
const SQUIGGLE = 'M3 11 C 7 3, 11 3, 13 9 S 19 16, 23 8 S 30 2, 33 9';

/**
 * The AI's "working on it" indicator: a little pen sketching a squiggle,
 * with a shimmering line of text that changes every couple of seconds.
 * `status` (from the server) replaces the rotating phrases when present.
 */
export function Thinking({
  phrases,
  status,
  writing = false,
}: {
  phrases: string[];
  status?: string;
  /** Text has started arriving: show a quieter "Writing…". */
  writing?: boolean;
}) {
  const [i, setI] = useState(0);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const tick = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(tick);
  }, []);
  useEffect(() => {
    if (status || writing) return;
    const t = setInterval(() => setI((n) => (n + 1) % phrases.length), 2400);
    return () => clearInterval(t);
  }, [phrases.length, status, writing]);

  const text = writing ? 'Writing…' : (status ?? phrases[i % phrases.length]!);

  return (
    <div className="sm-thinking" role="status" aria-live="polite">
      <svg className="sm-thinking-pen" viewBox="0 0 36 18" width="36" height="18" aria-hidden>
        <path className="sm-thinking-trail" d={SQUIGGLE} pathLength={100} />
        <circle className="sm-thinking-tip" r="2.2" style={{ offsetPath: `path('${SQUIGGLE}')` }} />
      </svg>
      <span className="sm-thinking-text">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={text}
            className="sm-shimmer"
            initial={{ opacity: 0, y: 6, filter: 'blur(2px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -6, filter: 'blur(2px)' }}
            transition={{ duration: 0.35, ease: EASE }}
          >
            {text}
          </motion.span>
        </AnimatePresence>
      </span>
      {seconds >= 5 && <span className="sm-thinking-time">{seconds}s</span>}
    </div>
  );
}
