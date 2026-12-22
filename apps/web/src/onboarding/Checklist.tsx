import { LuX } from 'react-icons/lu';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect } from 'react';
import { EASE } from '../ui/motion';
import { checklistDone, FLOW_STEPS, setOnboarding, useOnboarding, type FlowStep } from './store';

const LABELS: Record<FlowStep, { label: string; hint: string }> = {
  box: { label: 'Draw a box', hint: 'Press R, then drag on the board.' },
  arrow: { label: 'Connect two shapes', hint: 'Press A and drag from one shape to another.' },
  flip: { label: 'Flip the board', hint: 'Pull the bottom-left corner across.' },
  summary: { label: 'Summarize it', hint: 'Click Summarize in the top bar.' },
};

/**
 * "Draw your first flow": a small card that ticks itself off as you go, and
 * folds down to a badge. Goes away by itself a moment after the last tick.
 */
export function Checklist() {
  const onboarding = useOnboarding();
  const { checklist, done } = onboarding;
  const count = FLOW_STEPS.filter((s) => done[s]).length;
  const all = checklistDone(onboarding);

  useEffect(() => {
    if (!all || checklist === 'hidden') return;
    const t = setTimeout(() => setOnboarding({ checklist: 'hidden' }), 4000);
    return () => clearTimeout(t);
  }, [all, checklist]);

  return (
    <AnimatePresence>
      {checklist !== 'hidden' && (
        <motion.div
          key="checklist"
          layout
          className="sm-checklist"
          data-collapsed={checklist === 'collapsed' || undefined}
          initial={{ opacity: 0, y: 12, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.97 }}
          transition={{ duration: 0.3, ease: EASE }}
          style={{ borderRadius: 14 }}
        >
          {checklist === 'collapsed' ? (
            <motion.button
              layout="position"
              type="button"
              className="sm-checklist-badge"
              onClick={() => setOnboarding({ checklist: 'open' })}
              title="Show the first-flow checklist"
            >
              <Ring count={count} />
              First flow · {count}/{FLOW_STEPS.length}
            </motion.button>
          ) : (
            <motion.div layout="position" className="sm-checklist-body">
              <div className="sm-checklist-head">
                <Ring count={count} />
                <span className="flex-1 font-semibold">
                  {all ? 'You drew your first flow!' : 'Draw your first flow'}
                </span>
                <button
                  type="button"
                  className="sm-icon-btn"
                  onClick={() => setOnboarding({ checklist: 'collapsed' })}
                  aria-label="Fold the checklist"
                  title="Fold"
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor">
                    <path d="M6 9l6 6 6-6" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="sm-icon-btn"
                  onClick={() => setOnboarding({ checklist: 'hidden' })}
                  aria-label="Close the checklist"
                  title="Close (the menu brings it back)"
                >
                  <LuX size={16} aria-hidden />
                </button>
              </div>
              <ul>
                {FLOW_STEPS.map((s) => (
                  <li key={s} className="sm-checklist-item" data-done={done[s] || undefined}>
                    <span className="sm-checklist-tick" aria-hidden>
                      <svg viewBox="0 0 20 20" width="20" height="20">
                        <circle cx="10" cy="10" r="8.5" />
                        <motion.path
                          d="M6 10.5l2.6 2.6L14.2 7.4"
                          initial={false}
                          animate={{ pathLength: done[s] ? 1 : 0 }}
                          transition={{ duration: 0.35, ease: EASE }}
                        />
                      </svg>
                    </span>
                    <span>
                      <span className="sm-checklist-label">{LABELS[s].label}</span>
                      {!done[s] && <span className="sm-checklist-hint">{LABELS[s].hint}</span>}
                    </span>
                    <span className="sr-only">{done[s] ? '(done)' : '(to do)'}</span>
                  </li>
                ))}
              </ul>
            </motion.div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Progress ring: fills a quarter per step. */
function Ring({ count }: { count: number }) {
  const r = 7;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 18 18" width="18" height="18" className="sm-checklist-ring" aria-hidden>
      <circle cx="9" cy="9" r={r} />
      <motion.circle
        cx="9"
        cy="9"
        r={r}
        strokeDasharray={c}
        initial={false}
        animate={{ strokeDashoffset: c * (1 - count / FLOW_STEPS.length) }}
        transition={{ duration: 0.4, ease: EASE }}
        transform="rotate(-90 9 9)"
      />
    </svg>
  );
}
