import { forwardRef } from 'react';
import { motion } from 'motion/react';
import { EASE } from '../ui/motion';

/** A crumpled paper ball, centred on 0,0. */
const BALL = 'M-9 -2 L-7 -7 L-2 -9.5 L3 -8 L8 -6 L9.5 -1 L8 4 L4 8.5 L-1 9 L-6 7.5 L-9.5 3 Z';
/** Where the balls sit in the can (in order as it fills): x, y and a turn. */
const BALLS = [
  { x: 30, y: 15, r: 0 },
  { x: 53, y: 14, r: 40 },
  { x: 41, y: 10, r: -25 },
];

/**
 * The waste bin at the bottom-right of the board: a solid, open-top metal can
 * (no lid), with crumpled notes peeking over the rim when there are some. It's off-screen until it's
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
    /** A ball is going in or coming out (the can bounces). */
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
        <motion.svg
          viewBox="0 0 84 110"
          width="84"
          height="110"
          aria-hidden
          // A ball going in or coming out: the can gives a little bounce.
          animate={{ scaleY: open ? 0.94 : 1, scaleX: open ? 1.03 : 1 }}
          transition={{ type: 'spring', stiffness: 500, damping: 14 }}
          style={{ originY: 1 }}
        >
          <defs>
            <linearGradient id="sm-can-wall" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#1c1d20" />
              <stop offset="0.28" stopColor="#5b5e66" />
              <stop offset="0.42" stopColor="#3a3c42" />
              <stop offset="1" stopColor="#141518" />
            </linearGradient>
            <radialGradient id="sm-can-inside" cx="0.5" cy="0.35" r="0.7">
              <stop offset="0" stopColor="#0b0b0c" />
              <stop offset="1" stopColor="#26272b" />
            </radialGradient>
            <radialGradient id="sm-ball" cx="0.35" cy="0.3" r="0.8">
              <stop offset="0" stopColor="#fffdf6" />
              <stop offset="0.6" stopColor="#ece6d8" />
              <stop offset="1" stopColor="#cfc7b5" />
            </radialGradient>
          </defs>
          {/* The open top: the inside of the can, seen over the rim. */}
          <ellipse cx="42" cy="18" rx="36" ry="8" fill="url(#sm-can-inside)" />
          {/* Crumpled notes inside, peeking over the rim; more as it fills. */}
          {BALLS.slice(0, Math.min(count, BALLS.length)).map((b, i) => (
            <g key={i} transform={`translate(${b.x} ${b.y}) rotate(${b.r})`}>
              <path d={BALL} fill="url(#sm-ball)" />
            </g>
          ))}
          {/* The wall: solid, tapering to the base, lit from the left. */}
          <path d="M6 18 A36 8 0 0 0 78 18 L70 101 A28 6 0 0 1 14 101 Z" fill="url(#sm-can-wall)" />
          {/* A soft shine down the wall. */}
          <path
            d="M19 26 L23 99"
            stroke="rgb(255 255 255 / 0.18)"
            strokeWidth="3"
            strokeLinecap="round"
          />
          {/* Rolled rim at the top and a band at the base. */}
          <ellipse cx="42" cy="18" rx="36" ry="8" fill="none" stroke="#6d7079" strokeWidth="2.6" />
          <path
            d="M6.6 19.5 A36 8 0 0 0 77.4 19.5"
            fill="none"
            stroke="#2a2b30"
            strokeWidth="1.2"
          />
          <path d="M14 101 A28 6 0 0 0 70 101" fill="none" stroke="#0e0e10" strokeWidth="3" />
        </motion.svg>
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
