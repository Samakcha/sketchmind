import { LuMessageSquareText } from 'react-icons/lu';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { EASE } from '../ui/motion';
import { AnswerMarkdown, ErrorBox } from './Markdown';
import { Thinking, THINKING_PHRASES } from './Thinking';
import { useTypewriter } from './useTypewriter';
import { MAX_QUESTION_CHARS, type ChatTurn } from './useChat';

interface Props {
  turns: ChatTurn[];
  loaded: boolean;
  busy: boolean;
  /** Selected items; 0 means the question is about the whole board. */
  selectionCount: number;
  showProvider: boolean;
  onSend: (question: string) => void;
  onCancel: () => void;
  onClear: () => void;
  onFocus: (refs: Record<string, string>, shortIds: string[]) => void;
  onInsert: (text: string) => void;
  /** Built-in memory is on. */
  memoryOn: boolean;
  /** Undo a memory an answer added. */
  onForget: (turnId: string, memoryId: string) => void;
  /** Settings → About you. */
  onManageMemory: () => void;
}

/**
 * Three ways to start, each title a double meaning: what it does for the board,
 * and a term from AI (distillation, model parameters, next-token prediction).
 */
const STARTERS = [
  {
    title: 'Context, distilled',
    hint: 'Sum up this board in a few lines',
    prompt: 'Summarize this board in a few short lines.',
  },
  {
    title: 'Missing parameters',
    hint: "Find what's missing or unclear",
    prompt: 'What is missing, unclear or not connected on this board?',
  },
  {
    title: 'Next token',
    hint: 'What to work on next',
    prompt: 'Based on this board, what should I work on next?',
  },
];

export function ChatView(props: Props) {
  const { turns, loaded, busy, selectionCount } = props;
  const [draft, setDraft] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);

  // Follow the answer as it streams, unless the user scrolled up to read.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current && turns.length) el.scrollTop = el.scrollHeight;
  }, [turns]);

  const hasTurns = turns.length > 0;
  // Keep following the answer while it types out (its height changes without new turns).
  useEffect(() => {
    const list = listRef.current;
    const content = list?.firstElementChild;
    if (!list || !content) return;
    const ro = new ResizeObserver(() => {
      if (stick.current) list.scrollTop = list.scrollHeight;
    });
    ro.observe(content);
    return () => ro.disconnect();
  }, [hasTurns]);

  // Grow the input with its text, up to a few lines.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [draft]);

  useEffect(() => {
    if (!confirmClear) return;
    const t = setTimeout(() => setConfirmClear(false), 3000);
    return () => clearTimeout(t);
  }, [confirmClear]);

  const submit = (text = draft) => {
    if (!text.trim() || busy) return;
    stick.current = true;
    props.onSend(text);
    setDraft('');
    inputRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const scope =
    selectionCount === 0
      ? 'the whole board'
      : `${selectionCount} selected item${selectionCount === 1 ? '' : 's'}`;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={listRef}
        className="flex-1 overflow-y-auto px-4 py-3"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {loaded && turns.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: EASE }}
            className="mt-6 text-center"
          >
            <div className="sm-empty-icon">
              <LuMessageSquareText size={22} aria-hidden />
            </div>
            <p className="text-[14px] font-medium">Ask anything about this board</p>
            <p className="mt-1 text-[12px] text-slate-500 dark:text-slate-400">
              Answers use what&apos;s drawn here and link back to the shapes they mention.
            </p>
            <div className="mt-4 grid gap-2">
              {STARTERS.map((s) => (
                <button
                  key={s.title}
                  type="button"
                  className="sm-starter"
                  onClick={() => submit(s.prompt)}
                >
                  <span className="sm-starter-title">{s.title}</span>
                  <span className="sm-starter-hint">{s.hint}</span>
                </button>
              ))}
            </div>
          </motion.div>
        ) : (
          <ul className="grid gap-3" aria-live="polite">
            <AnimatePresence initial={false}>
              {turns.map((t) => (
                <motion.li
                  key={t.id}
                  layout="position"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.25, ease: EASE }}
                >
                  {t.role === 'user' ? (
                    <UserTurn turn={t} />
                  ) : (
                    <AssistantTurn turn={t} {...props} />
                  )}
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </div>

      <div className="border-t border-black/10 px-3 pt-2 pb-3 dark:border-white/10">
        <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <span
              className={`inline-block h-1.5 w-1.5 rounded-full ${selectionCount ? 'bg-sky-500' : 'bg-slate-400'}`}
            />
            Asking about {scope}
          </span>
          {turns.length > 0 && (
            <button
              type="button"
              className="sm-link"
              onClick={() => {
                if (!confirmClear) return setConfirmClear(true);
                setConfirmClear(false);
                props.onClear();
              }}
            >
              {confirmClear ? 'Click again to clear' : 'Clear chat'}
            </button>
          )}
        </div>
        <div className="sm-chat-input">
          <textarea
            ref={inputRef}
            rows={1}
            value={draft}
            maxLength={MAX_QUESTION_CHARS}
            placeholder="Ask, or say “mind map of…”"
            aria-label="Ask about your board"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
          />
          {busy ? (
            <button
              type="button"
              className="sm-send"
              onClick={props.onCancel}
              aria-label="Stop the answer"
              title="Stop"
            >
              <span className="block h-2.5 w-2.5 rounded-[2px] bg-current" />
            </button>
          ) : (
            <button
              type="button"
              className="sm-send"
              disabled={!draft.trim()}
              onClick={() => submit()}
              aria-label="Send"
              title="Send (Enter)"
            >
              <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden>
                <path
                  d="M10 16V4M4.5 9.5 10 4l5.5 5.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          )}
        </div>
        <p className="sm-memory-note">
          {props.memoryOn ? 'Remembers useful things you share. ' : 'Memory is off. '}
          <button type="button" className="sm-link" onClick={props.onManageMemory}>
            {props.memoryOn ? 'Manage' : 'Turn on'}
          </button>
        </p>
      </div>
    </div>
  );
}

function UserTurn({ turn }: { turn: ChatTurn }) {
  return (
    <div className="flex flex-col items-end">
      <div className="sm-bubble">{turn.content}</div>
      {turn.scopeLabel && (
        <span className="mt-0.5 text-[10px] text-slate-400 dark:text-slate-500">
          {turn.scopeLabel}
        </span>
      )}
    </div>
  );
}

function AssistantTurn({
  turn,
  showProvider,
  onFocus,
  onInsert,
  onForget,
}: { turn: ChatTurn } & Props) {
  const [copied, setCopied] = useState(false);
  const refs = turn.refs ?? {};
  const typed = useTypewriter(turn.content, !!turn.status);
  const working = !!turn.status || typed.typing;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(turn.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked; nothing else to do.
    }
  };

  return (
    <div className="sm-answer">
      {typed.text && (
        <AnswerMarkdown
          text={typed.text}
          labelOf={(id) => turn.labels?.[id]}
          onFocus={(ids) => onFocus(refs, ids)}
        />
      )}
      {turn.status && (turn.drawing || !typed.text) && (
        <div className="mt-1">
          <Thinking phrases={turn.drawing ? THINKING_PHRASES.mindmap : THINKING_PHRASES.chat} />
        </div>
      )}
      {turn.error && !typed.typing && <ErrorBox error={turn.error} />}
      {!working &&
        turn.remembered?.map((m) => (
          <div key={m.id} className="sm-remembered">
            <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
              <path
                d="M3.5 8.5l3 3 6-7"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="min-w-0 flex-1">
              Remembered: <span className="sm-remembered-text">{m.text}</span>
            </span>
            <button type="button" className="sm-link" onClick={() => onForget(turn.id, m.id)}>
              Undo
            </button>
          </div>
        ))}
      {!working && turn.content && (
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400 dark:text-slate-500">
          {turn.partial && !turn.error && <span>Stopped</span>}
          <button type="button" className="sm-link" onClick={copy}>
            {copied ? 'Copied ✓' : 'Copy'}
          </button>
          <button type="button" className="sm-link" onClick={() => onInsert(turn.content)}>
            Insert on board
          </button>
          {showProvider && turn.provider && (
            <span className="ml-auto">
              {turn.provider}
              {turn.model ? ` · ${turn.model}` : ''}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
