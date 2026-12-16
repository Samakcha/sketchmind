import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { parseBrief } from '@sketchmind/shared';
import { EASE } from '../ui/motion';
import { MORPH_CLOSE, MORPH_OPEN, useHoverOpen } from '../ui/useHoverOpen';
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
  onFocus: (refs: Record<string, string>, shortIds: string[]) => void;
  onInsert: (text: string) => void;
  /** Open the AI chat and ask it for a full summary. */
  onSummarizeInChat: () => void;
}

/**
 * The Summarize button in the middle of the top bar. On click or hover it grows
 * into a card with a short bullet summary of the whole board: as many bullets as
 * the work needs, up to 6. When there's more than that, the card offers to
 * continue in the AI chat.
 */
export function QuickSummary(props: Props) {
  const { run, enabled } = props;
  const [copied, setCopied] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const { open, setOpen, toggle, hoverProps } = useHoverOpen(root, {
    onOpen: props.onRun,
    // A little longer than the menu, so passing the mouse over it doesn't start a summary.
    openDelay: 220,
  });
  const live = run?.status === 'loading' || run?.status === 'streaming';
  const parsed = parseBrief(run?.text ?? '');
  const typed = useTypewriter(parsed.text, live);
  const finished = !!run && !live && !typed.typing;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(parsed.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked; nothing else to do.
    }
  };

  const trigger = (
    <>
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
        <path
          d="M4 6h2M9 6h11M4 12h2M9 12h11M4 18h2M9 18h7"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
      <span className="hidden sm:inline">Summarize</span>
    </>
  );

  return (
    <div className="sm-qs" ref={root} {...(enabled ? hoverProps : {})}>
      {/* Holds the button's place while the real one grows into the card. */}
      <span className="sm-btn-ghost sm-qs-ghost" aria-hidden="true">
        {trigger}
      </span>
      <div className="sm-qs-anchor">
        <motion.div
          layout
          className="sm-qs-morph"
          data-open={open || undefined}
          style={{ borderRadius: open ? 18 : 8 }}
          transition={{ layout: open ? MORPH_OPEN : MORPH_CLOSE }}
        >
          <motion.button
            layout="position"
            transition={{ layout: open ? MORPH_OPEN : MORPH_CLOSE }}
            type="button"
            className="sm-btn-ghost sm-qs-trigger"
            data-active={open}
            disabled={!enabled}
            aria-expanded={open}
            title={enabled ? 'Summarize the whole board' : 'Draw something first'}
            onClick={toggle}
          >
            {trigger}
            {open && <span className="sm-qs-scope">· whole board</span>}
          </motion.button>

          <AnimatePresence initial={false} mode="popLayout">
            {open && (
              <motion.div
                key="body"
                layout="position"
                className="sm-qs-body"
                role="dialog"
                aria-label="Board summary"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { delay: 0.08, duration: 0.2 } }}
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
              >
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
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </div>
    </div>
  );
}
