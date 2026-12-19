import { LuX } from 'react-icons/lu';
import { useState } from 'react';
import { memoryStore, useMemories } from '../memory/store';
import { setPrefs, usePrefs } from '../prefs';

/**
 * Settings → About you: everything the AI remembers, kept only in this
 * browser. Each memory can be deleted, all of them forgotten at once, and
 * memory switched off.
 */
export function AboutYou() {
  const { memoryOn } = usePrefs();
  const memories = useMemories() ?? [];
  const [confirm, setConfirm] = useState(false);
  const facts = memories.filter((m) => m.kind === 'fact');
  const boards = memories.filter((m) => m.kind === 'board');

  return (
    <section className="mt-5" aria-labelledby="about-you">
      <div className="flex items-center justify-between gap-3">
        <h3 id="about-you" className="sm-field-label !mb-0">
          About you
        </h3>
        <button
          type="button"
          role="switch"
          aria-checked={memoryOn}
          aria-label="Memory"
          className="flex items-center gap-2 text-[13px]"
          onClick={() => setPrefs({ memoryOn: !memoryOn })}
        >
          Memory
          <span className="sm-switch" data-on={memoryOn || undefined}>
            <span className="sm-switch-knob" />
          </span>
        </button>
      </div>
      <p className="mt-1 text-[12px] text-[var(--sm-muted)]">
        {memoryOn
          ? 'The AI remembers useful things you tell it and the summaries of your boards, and uses them in later chats. Kept only in this browser.'
          : 'Memory is off: the AI neither saves nor uses anything below.'}
      </p>

      {memories.length === 0 ? (
        <p className="sm-memory-empty">Nothing remembered yet.</p>
      ) : (
        <div className="sm-memory-list">
          {[
            ['What you told it', facts],
            ['Your boards', boards],
          ].map(([title, list]) =>
            (list as typeof memories).length ? (
              <div key={title as string}>
                <p className="sm-memory-group">{title as string}</p>
                <ul>
                  {(list as typeof memories).map((m) => (
                    <li key={m.id} className="sm-memory-item">
                      <span className="min-w-0 flex-1">{m.text}</span>
                      <button
                        type="button"
                        className="sm-icon-btn"
                        aria-label={`Forget: ${m.text}`}
                        title="Forget this"
                        onClick={() => void memoryStore.remove(m.id)}
                      >
                        <LuX size={16} aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null,
          )}
        </div>
      )}
      {memories.length > 0 && (
        <button
          type="button"
          className="sm-link mt-2 text-[12px] text-red-600"
          onClick={() => {
            if (!confirm) return setConfirm(true);
            setConfirm(false);
            void memoryStore.clear();
          }}
          onBlur={() => setConfirm(false)}
        >
          {confirm ? 'Click again to forget everything' : 'Forget everything'}
        </button>
      )}
    </section>
  );
}
