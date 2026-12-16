import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { parseBrief } from '@sketchmind/shared';
import { EASE } from '../ui/motion';
import { AnswerMarkdown, ErrorBox } from '../ai/Markdown';
import { Thinking, THINKING_PHRASES } from '../ai/Thinking';
import type { AIRun } from '../ai/useAI';
import { useTypewriter } from '../ai/useTypewriter';

interface Props {
  run: AIRun | null;
  /** Anything on the board to summarize. */
  enabled: boolean;
  showProvider: boolean;
  onRun: () => void;
  onCancel: () => void;
  onFocus: (refs: Record<string, string>, shortIds: string[]) => void;
  onInsert: (text: string) => void;
  /** Open the AI chat and ask it for a full summary. */
  onSummarizeInChat: () => void;
}

/**
 * The top bar's Summarize button. It opens a card with a short bullet summary of
 * the whole board: as many bullets as the work needs, up to 6. When there's more
 * than that, the card offers to continue in the AI chat.
 */
export function QuickSummary(props: Props) {
  const { run, enabled } = props;
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const live = run?.status === 'loading' || run?.status === 'streaming';
  const parsed = parseBrief(run?.text ?? '');
  const typed = useTypewriter(parsed.text, live);
  const finished = !!run && !live && !typed.typing;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  });

  function close() {
    setOpen(false);
    if (live) props.onCancel();
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(parsed.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked; nothing else to do.
    }
  };

  return (
    <div className="sm-qs" ref={root}>
      <button
        type="button"
        className="sm-btn-ghost"
        data-active={open}
        disabled={!enabled}
        aria-expanded={open}
        title={enabled ? 'Summarize the whole board' : 'Draw something first'}
        onClick={() => {
          if (open) return close();
          setOpen(true);
          props.onRun();
        }}
      >
        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
          <path
            d="M4 6h2M9 6h11M4 12h2M9 12h11M4 18h2M9 18h7"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
        <span className="hidden sm:inline">Summarize</span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            className="sm-qs-card"
            role="dialog"
            aria-label="Board summary"
            style={{ transformOrigin: 'top right' }}
            initial={{ opacity: 0, y: -8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97, transition: { duration: 0.15 } }}
            transition={{ duration: 0.28, ease: EASE }}
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[12px] font-semibold tracking-wide text-[var(--sm-muted)] uppercase">
                Summary · whole board
              </span>
              <button
                type="button"
                className="sm-icon-btn"
                onClick={close}
                aria-label="Close summary"
                title="Close"
              >
                ✕
              </button>
            </div>

            {typed.text ? (
              <AnswerMarkdown
                text={typed.text}
                labelOf={(id) => run?.graph.nodes.find((n) => n.shortId === id)?.label}
                onFocus={(ids) => run && props.onFocus(run.graph.refs, ids)}
              />
            ) : (
              live && <Thinking phrases={THINKING_PHRASES.brief} />
            )}

            {run?.status === 'error' && run.error && <ErrorBox error={run.error} />}

            <AnimatePresence>
              {finished && run?.status !== 'error' && parsed.text && (
                <motion.div
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.25, ease: EASE }}
                  className="mt-3"
                >
                  {parsed.more && (
                    <button
                      type="button"
                      className="sm-qs-more"
                      onClick={() => {
                        setOpen(false);
                        props.onSummarizeInChat();
                      }}
                    >
                      There&apos;s more here. Summarize in chat
                      <span aria-hidden>→</span>
                    </button>
                  )}
                  <div className="mt-2 flex items-center gap-3 text-[11px] text-[var(--sm-muted)]">
                    <button type="button" className="sm-link" onClick={copy}>
                      {copied ? 'Copied ✓' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      className="sm-link"
                      onClick={() => {
                        props.onInsert(parsed.text);
                        setOpen(false);
                      }}
                    >
                      Insert on board
                    </button>
                    {props.showProvider && run?.provider && (
                      <span className="ml-auto">
                        {run.provider}
                        {run.cached ? ' · cached' : ''}
                      </span>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
