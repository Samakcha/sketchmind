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
  onRun: () => void;
  onFocus: (refs: Record<string, string>, shortIds: string[]) => void;
  onInsert: (text: string) => void;
  /** Open the AI chat and ask it for a full summary. */
  onSummarizeInChat: () => void;
  /** Just open the AI chat. */
  onMoveToChat: () => void;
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
          layoutDependency={open}
          className="sm-qs-morph"
          data-open={open || undefined}
          style={{ borderRadius: open ? 18 : 8 }}
          transition={{ layout: open ? MORPH_OPEN : MORPH_CLOSE }}
        >
          <div className="sm-qs-head">
            <motion.button
              layout="position"
              layoutDependency={open}
              transition={{ layout: open ? MORPH_OPEN : MORPH_CLOSE }}
              type="button"
              className="sm-btn-ghost sm-qs-trigger"
              data-active={open}
              disabled={!enabled}
              aria-expanded={open}
              title={
                open ? undefined : enabled ? 'Summarize the whole board' : 'Draw something first'
              }
              onClick={toggle}
            >
              {trigger}
              {open && <span className="sm-qs-scope">· whole board</span>}
            </motion.button>
            <AnimatePresence initial={false}>
              {open && (
                <motion.button
                  key="to-chat"
                  type="button"
                  className="sm-qs-tochat"
                  aria-label="Move to AI chat"
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1, transition: { delay: 0.1, duration: 0.2 } }}
                  exit={{ opacity: 0, transition: { duration: 0.1 } }}
                  onClick={(e) => {
                    const card = e.currentTarget.closest<HTMLElement>('.sm-qs-morph');
                    if (card && run) flyToChat(card);
                    setOpen(false);
                    props.onMoveToChat();
                  }}
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                    <path
                      d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-8l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5z"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M12 8.2l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8z"
                      fill="currentColor"
                    />
                  </svg>
                  <span className="sm-tip" role="tooltip">
                    Move to AI chat
                  </span>
                </motion.button>
              )}
            </AnimatePresence>
          </div>

          <AnimatePresence initial={false} mode="popLayout">
            {open && (
              <motion.div
                key="body"
                layout="position"
                layoutDependency={open}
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

/**
 * The card visibly travels into the chat: a copy of it flies from the top bar
 * to where the summary lands at the end of the conversation, shrinking to the
 * chat's width and fading as the real message appears there.
 */
function flyToChat(card: HTMLElement) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const from = card.getBoundingClientRect();
  const ghost = card.cloneNode(true) as HTMLElement;
  ghost.setAttribute('aria-hidden', 'true');
  ghost.classList.add('sm-qs-fly');
  Object.assign(ghost.style, {
    position: 'fixed',
    left: `${from.left}px`,
    top: `${from.top}px`,
    width: `${from.width}px`,
    height: `${from.height}px`,
    margin: '0',
    transformOrigin: '0 0',
  });
  (card.closest('.sm-app') ?? document.body).appendChild(ghost);

  // Where it lands: the chat column, just above the input box.
  const panel = document.querySelector('.sm-panel-inner')?.getBoundingClientRect();
  const panelW = panel?.width || 380;
  const toW = panelW - 32;
  const scale = toW / from.width;
  // While the panel slides open its left edge is still moving; aim for where it ends up.
  const panelRight =
    panel && panel.right <= window.innerWidth + 1 ? panel.right : window.innerWidth;
  const toLeft = panelRight - panelW + 16;
  const toTop = Math.max(110, window.innerHeight - 150 - from.height * scale);
  const dx = toLeft - from.left;
  const dy = toTop - from.top;
  ghost
    .animate(
      [
        { transform: 'translate(0, 0) scale(1)', opacity: 1, offset: 0 },
        { opacity: 1, offset: 0.7 },
        { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: 0 },
      ],
      { duration: 650, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', fill: 'forwards' },
    )
    .finished.finally(() => ghost.remove());
}
