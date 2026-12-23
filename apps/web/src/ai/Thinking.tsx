import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { AIAction } from '@sketchmind/shared';
import { EASE } from '../ui/motion';
import { MORPH_SHAPES } from './morphShapes';

/** What the AI is "doing" while it works, rotated so a long wait doesn't feel stuck. */
export const THINKING_PHRASES: Record<AIAction | 'chat' | 'mindmap', string[]> = {
  summarize: ['Reading your board…', 'Picking out the main ideas…', 'Writing it up…'],
  explain: ['Finding where it starts…', 'Following the arrows…', 'Tracing each branch…'],
  find_gaps: ['Checking every branch…', 'Looking for dead ends…', 'Looking for loose arrows…'],
  tasks: ['Reading your board…', 'Working out what comes first…', 'Writing the to-do list…'],
  document: ['Reading your board…', 'Sorting it into sections…', 'Writing it up…'],
  brief: ['Reading your board…', 'Picking out what matters…', 'Boiling it down…'],
  mindmap: ['Finding the main parts…', 'Sorting out the branches…', 'Drawing your mind map…'],
  chat: ['Reading your board…', 'Thinking it through…', 'Putting an answer together…'],
};

/**
 * The AI's "working on it" indicator: an icon that keeps morphing from a pen
 * into a sheet of paper into a drawn line and back, with a shimmering line of text that changes every couple of seconds.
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
  const [shape, setShape] = useState(0);
  const still = useReducedMotion();

  useEffect(() => {
    const start = Date.now();
    const tick = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(tick);
  }, []);
  useEffect(() => {
    if (still) return;
    const t = setInterval(() => setShape((n) => (n + 1) % MORPH_SHAPES.length), 1100);
    return () => clearInterval(t);
  }, [still]);
  useEffect(() => {
    if (status || writing) return;
    const t = setInterval(() => setI((n) => (n + 1) % phrases.length), 2400);
    return () => clearInterval(t);
  }, [phrases.length, status, writing]);

  const text = writing ? 'Writing…' : (status ?? phrases[i % phrases.length]!);

  return (
    <div className="sm-thinking" role="status" aria-live="polite">
      <svg className="sm-thinking-morph" viewBox="0 0 24 24" width="22" height="22" aria-hidden>
        <motion.path
          initial={false}
          animate={{
            d: MORPH_SHAPES[shape]!.d,
            fillOpacity: MORPH_SHAPES[shape]!.fill,
            rotate: MORPH_SHAPES[shape]!.rotate,
          }}
          transition={{ duration: 0.7, ease: [0.65, 0, 0.35, 1] }}
          style={{ originX: '50%', originY: '50%' }}
        />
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
