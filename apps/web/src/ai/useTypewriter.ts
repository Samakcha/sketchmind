import { useEffect, useRef, useState } from 'react';

/**
 * Reveal streamed text at a smooth, steady pace instead of in network-sized
 * chunks. It speeds up when it falls behind, so it never lags far. Text that
 * was already complete when it first appeared (a saved answer) shows at once.
 * No cursor is drawn: the text simply grows.
 */
export function useTypewriter(target: string, live: boolean) {
  const animate = useRef(live);
  if (live) animate.current = true;
  const [shown, setShown] = useState(() => (live ? 0 : target.length));
  const pos = useRef(shown);
  const targetRef = useRef(target);
  targetRef.current = target;

  useEffect(() => {
    if (!animate.current) {
      pos.current = target.length;
      setShown(target.length);
      return;
    }
    if (pos.current >= target.length) return;
    let frame = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      const goal = targetRef.current.length;
      const backlog = goal - pos.current;
      // About 90 characters a second at minimum, faster the further behind it is.
      const perSecond = Math.max(90, backlog * 6);
      pos.current = Math.min(goal, pos.current + (perSecond * dt) / 1000);
      setShown(Math.floor(pos.current));
      if (pos.current < goal) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);

  const text = target.slice(0, shown);
  return { text, typing: shown < target.length };
}
