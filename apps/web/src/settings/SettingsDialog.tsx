import { LuX } from 'react-icons/lu';
import { useEffect } from 'react';
import { PRESET_MODES, type PresetMode } from '@sketchmind/shared';
import { APP_NAME } from '../config';
import { setPrefs, usePrefs } from '../prefs';
import { ModalBackdrop, ModalPanel } from '../ui/motion';
import { AboutYou } from './AboutYou';

const MODES: Record<PresetMode, { label: string; hint: string }> = {
  general: { label: 'General', hint: 'Balanced answers for any board.' },
  student: { label: 'Student', hint: 'Study-friendly summaries and explanations.' },
  developer: {
    label: 'Developer',
    hint: 'Architecture critique: failure points, caching, errors, security.',
  },
  product: {
    label: 'Product / team',
    hint: 'User-flow edge cases, missing states, handoff notes.',
  },
};

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const prefs = usePrefs();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <ModalBackdrop onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <ModalPanel
        className="sm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="settings-title" className="text-[17px] font-semibold">
            Settings
          </h2>
          <button type="button" className="sm-icon-btn" onClick={onClose} aria-label="Close">
            <LuX size={16} aria-hidden />
          </button>
        </div>

        <label className="block">
          <span className="sm-field-label">Your name (shown in the title block)</span>
          <input
            className="sm-input"
            value={prefs.userName}
            maxLength={60}
            placeholder="e.g. Sam"
            onChange={(e) => setPrefs({ userName: e.target.value })}
          />
        </label>

        <fieldset className="mt-5">
          <legend className="sm-field-label">I'm using this for…</legend>
          <div className="grid gap-2">
            {PRESET_MODES.map((m) => (
              <label key={m} className="sm-radio" data-active={prefs.mode === m}>
                <input
                  type="radio"
                  name="mode"
                  checked={prefs.mode === m}
                  onChange={() => setPrefs({ mode: m })}
                />
                <span>
                  <span className="block text-[14px] font-medium">{MODES[m].label}</span>
                  <span className="block text-[12px] opacity-70">{MODES[m].hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <label className="mt-5 flex items-center gap-2 text-[14px]">
          <input
            type="checkbox"
            checked={prefs.showProvider}
            onChange={(e) => setPrefs({ showProvider: e.target.checked })}
          />
          Show which AI provider answered
        </label>

        <AboutYou />

        <div className="mt-5 rounded-lg bg-black/5 p-3 text-[12px] leading-relaxed dark:bg-white/5">
          <p className="font-semibold">About {APP_NAME} and your data</p>
          <p className="mt-1">
            Your boards are saved only in this browser (IndexedDB). When you use an AI action, the
            text and structure of what you selected is sent to a third-party AI provider (Google
            Gemini, Groq or OpenRouter) through the {APP_NAME} server. Free tiers of these providers
            may use that data to improve their models, so avoid sending anything sensitive. With
            memory on, a few relevant memories are sent along with your chat questions.
          </p>
        </div>
      </ModalPanel>
    </ModalBackdrop>
  );
}
