import { useState } from 'react';
import { APP_NAME } from '../config';
import { setPrefs, usePrefs } from '../prefs';
import { ModalBackdrop, ModalPanel } from '../ui/motion';

/**
 * First visit: what this is, and your name for the title block. Then either a
 * tour (Show me around) or straight to the board (Skip).
 */
export function WelcomeCard({ onTour, onSkip }: { onTour: () => void; onSkip: () => void }) {
  const prefs = usePrefs();
  const [name, setName] = useState(prefs.userName);
  const save = () => setPrefs({ userName: name.trim() });

  return (
    <ModalBackdrop>
      <ModalPanel
        className="sm-modal sm-welcome"
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
      >
        <img src="/favicon.svg" alt="" className="mx-auto h-14 w-14" draggable={false} />
        <h2 id="welcome-title" className="sm-welcome-title">
          Welcome to {APP_NAME}
        </h2>
        <p className="sm-welcome-lead">
          A blueprint whiteboard with an AI that reads what you draw: it summarizes, explains and
          finds the gaps in your flows.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
            onTour();
          }}
        >
          <label className="block text-left">
            <span className="sm-field-label">What should we call you?</span>
            <input
              className="sm-input"
              value={name}
              maxLength={60}
              placeholder="Your name, for the title block"
              autoFocus
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              className="sm-btn"
              onClick={() => {
                save();
                onSkip();
              }}
            >
              Skip
            </button>
            <button type="submit" className="sm-btn-primary">
              Show me around
            </button>
          </div>
        </form>
      </ModalPanel>
    </ModalBackdrop>
  );
}

/** After the tour (or Skip): start on a clean board, or with the first-flow checklist. */
export function FlowChoice({ onEmpty, onFlow }: { onEmpty: () => void; onFlow: () => void }) {
  return (
    <ModalBackdrop>
      <ModalPanel
        className="sm-modal sm-welcome"
        role="dialog"
        aria-modal="true"
        aria-labelledby="choice-title"
      >
        <h2 id="choice-title" className="sm-welcome-title">
          How do you want to start?
        </h2>
        <div className="sm-choice">
          <button type="button" className="sm-choice-opt" onClick={onEmpty}>
            <span className="sm-choice-art" aria-hidden>
              <svg viewBox="0 0 64 44" fill="none" stroke="currentColor" strokeWidth="1.6">
                <rect x="3" y="3" width="58" height="38" rx="3" strokeDasharray="3 3" />
              </svg>
            </span>
            <span className="sm-choice-label">Empty board</span>
            <span className="sm-choice-hint">Just start drawing.</span>
          </button>
          <button type="button" className="sm-choice-opt" onClick={onFlow} autoFocus>
            <span className="sm-choice-art" aria-hidden>
              <svg viewBox="0 0 64 44" fill="none" stroke="currentColor" strokeWidth="1.6">
                <rect x="4" y="14" width="18" height="14" rx="2" />
                <rect x="42" y="14" width="18" height="14" rx="2" />
                <path d="M23 21h17m-5-4 5 4-5 4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="sm-choice-label">Draw my first flow</span>
            <span className="sm-choice-hint">A short checklist guides you.</span>
          </button>
        </div>
      </ModalPanel>
    </ModalBackdrop>
  );
}
