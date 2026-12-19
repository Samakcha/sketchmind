import { forwardRef } from 'react';
import { motion } from 'motion/react';
import { EASE } from '../ui/motion';

/**
 * The waste bin at the bottom-right of the board. It's off-screen until it's
 * needed: it slides in when a note is thrown away (or when the user asks for
 * it, to take a note back out), and slides back out afterwards. Clicking it
 * takes the last note back out.
 *
 * The ref is the bin's opening, where paper balls go in and come out.
 */
export const Bin = forwardRef<
  HTMLDivElement,
  {
    shown: boolean;
    count: number;
    /** Lid lifts: a ball is going in or coming out. */
    open: boolean;
    ink: string;
    onTakeOut: () => void;
    onHide: () => void;
  }
>(function Bin({ shown, count, open, ink, onTakeOut, onHide }, mouthRef) {
  return (
    <motion.div
      className="sm-bin"
      initial={false}
      animate={{ x: shown ? 0 : 160, opacity: shown ? 1 : 0 }}
      transition={{ duration: 0.38, ease: EASE }}
      style={{ pointerEvents: shown ? 'auto' : 'none', color: ink }}
      aria-hidden={!shown}
    >
      <button
        type="button"
        className="sm-bin-body"
        onClick={onTakeOut}
        disabled={!count}
        tabIndex={shown ? 0 : -1}
        title={count ? 'Take the last note back out' : 'The bin is empty'}
        aria-label={
          count ? `Take the last note out of the bin (${count} in it)` : 'The bin is empty'
        }
      >
        <div ref={mouthRef} className="sm-bin-mouth" />
        <svg viewBox="0 0 84 110" width="84" height="110" aria-hidden>
          <motion.g
            animate={{ rotate: open ? -28 : 0, y: open ? -4 : 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 18 }}
            style={{ originX: '76px', originY: '22px' }}
          >
            {/* Lid and handle */}
            <path d="M6 22.5 C 28 20.8, 56 21.6, 78 22.2 L 77.4 28.6 C 56 29.4, 28 29, 6.6 28.8 Z" />
            <path d="M33 21.5 C 33 15, 51 15.2, 51 21.3" />
          </motion.g>
          {/* Body: slightly tapered, with ribs */}
          <path d="M11 33 C 30 34, 55 33.6, 73 33.2 L 66.4 104 C 50 105.2, 33 105, 17.6 104.2 Z" />
          <path d="M28 42 L 30 95" />
          <path d="M42 42 C 41.6 60, 42.4 78, 42 96" />
          <path d="M56 42 L 54 95" />
        </svg>
        {count > 0 && <span className="sm-bin-count">{count}</span>}
      </button>
      <button
        type="button"
        className="sm-bin-hide"
        onClick={onHide}
        tabIndex={shown ? 0 : -1}
        aria-label="Hide the bin"
        title="Hide the bin"
      >
        ›
      </button>
    </motion.div>
  );
});
