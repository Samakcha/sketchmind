import { LuPencilLine, LuSparkles, LuX } from 'react-icons/lu';
import { useEffect, useState } from 'react';
import type { AIAction, Issue, PresetMode } from '@sketchmind/shared';
import { AnimatePresence, motion } from 'motion/react';
import { EASE } from '../ui/motion';
import { ChatView } from './ChatView';
import { AnswerMarkdown, ErrorBox } from './Markdown';
import { Thinking, THINKING_PHRASES } from './Thinking';
import { ACTION_LABELS, PANEL_ACTIONS, type AIRun } from './useAI';
import type { ChatTurn } from './useChat';

export interface SelectionInfo {
  /** Selected items, not counting labels inside shapes. 0 = whole board. */
  count: number;
  /** Anything on the board at all. */
  boardHasContent: boolean;
}

interface Props {
  open: boolean;
  onClose: () => void;
  selection: SelectionInfo;
  run: AIRun | null;
  mode: PresetMode;
  showProvider: boolean;
  onAction: (action: AIAction) => void;
  onCancel: () => void;
  onFocus: (refs: Record<string, string>, shortIds: string[]) => void;
  onInsert: (text: string) => void;
  onOpenSettings: () => void;
  /** Open "Start from an idea". */
  onIdea: () => void;
  /** Open "Mind map from a topic". */
  onMindMap: () => void;
  tab: PanelTab;
  onTab: (tab: PanelTab) => void;
  chat: {
    turns: ChatTurn[];
    loaded: boolean;
    busy: boolean;
    cancel: () => void;
    clear: () => void;
    forget: (turnId: string, memoryId: string) => void;
  };
  memoryOn: boolean;
  onAsk: (question: string) => void;
}

export type PanelTab = 'actions' | 'chat';

const PANEL_WIDTH = 360;

/** On phones the panel is a bottom sheet that slides up; on wider screens it slides in from the side. */
function useIsSheet() {
  const query = '(max-width: 768px)';
  const [sheet, setSheet] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(query).matches,
  );
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setSheet(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return sheet;
}

const TABS: { id: PanelTab; label: string }[] = [
  { id: 'actions', label: 'Actions' },
  { id: 'chat', label: 'Chat' },
];

const MODE_LABEL: Record<PresetMode, string> = {
  general: 'General',
  student: 'Student',
  developer: 'Developer',
  product: 'Product / team',
};

/**
 * Button titles with a double meaning, like the chat's starters: what the
 * button does for the board, and a term from AI. The line under each says
 * plainly what it does.
 */
const ACTION_TITLE: Record<AIAction, string> = {
  summarize: 'Compressed context',
  explain: 'Chain of thought',
  find_gaps: 'Edge cases',
  brief: 'Compressed context',
};

const ACTION_HINT: Record<AIAction, string> = {
  summarize: 'Sum it up: a TL;DR plus a few bullets',
  explain: 'Walk through the flow step by step',
  find_gaps: 'Find gaps: missing branches, dead ends, loose arrows',
  brief: 'A few bullets',
};

const SEVERITY_DOT: Record<Issue['severity'], string> = {
  high: 'bg-red-500',
  medium: 'bg-amber-400',
  low: 'bg-slate-400',
};

function issuesToMarkdown(run: AIRun): string {
  const lines = run.issues.map(
    (i) => `- **${i.severity}** · ${i.message}${i.suggestion ? ` _Fix: ${i.suggestion}_` : ''}`,
  );
  if (!lines.length) lines.push('- No problems found.');
  if (run.overall) lines.push('', run.overall);
  return lines.join('\n');
}

export function AIPanel(props: Props) {
  const { open, onClose, selection, run, mode, showProvider, tab, chat } = props;
  const [copied, setCopied] = useState(false);
  const busy = run?.status === 'loading' || run?.status === 'streaming';
  const scopeText =
    selection.count === 0
      ? 'Whole board'
      : `${selection.count} item${selection.count === 1 ? '' : 's'} selected`;

  const output = run ? (run.action === 'find_gaps' ? issuesToMarkdown(run) : run.text) : '';
  const canUseOutput =
    !!run &&
    !busy &&
    output.trim().length > 0 &&
    !(run.action !== 'find_gaps' && run.status === 'error');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked (e.g. insecure origin); nothing else to do.
    }
  };

  const sheet = useIsSheet();
  const motionProps = sheet
    ? { initial: { y: '100%' }, animate: { y: 0 }, exit: { y: '100%' } }
    : { initial: { width: 0 }, animate: { width: PANEL_WIDTH }, exit: { width: 0 } };

  // Ways to start from nothing: shown on an empty board too.
  const startActions = (
    <>
      <button type="button" className="sm-action" disabled={busy} onClick={props.onIdea}>
        <span className="sm-starter-title">From prompt to plan</span>
        <span className="sm-starter-hint">Describe an idea, get next steps and a flowchart</span>
      </button>
      <button type="button" className="sm-action" disabled={busy} onClick={props.onMindMap}>
        <span className="sm-starter-title">Neural network</span>
        <span className="sm-starter-hint">Name a topic, get a mind map of its parts</span>
      </button>
    </>
  );

  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.aside
          key="panel"
          className="sm-panel"
          aria-label="AI panel"
          {...motionProps}
          transition={{ duration: sheet ? 0.4 : 0.45, ease: EASE }}
        >
          <div className="sm-panel-inner">
            <header className="flex items-center justify-between gap-2 border-b border-black/10 px-4 py-3 dark:border-white/10">
              <div className="flex items-center gap-2">
                <LuSparkles size={18} className="sm-ai-mark" aria-hidden />
                <h2 className="text-[15px] font-semibold">AI</h2>
                <button
                  type="button"
                  onClick={props.onOpenSettings}
                  className="sm-chip"
                  title="Change what you're using Sketchmind for"
                >
                  {MODE_LABEL[mode]}
                </button>
              </div>
              <button
                type="button"
                className="sm-icon-btn"
                onClick={onClose}
                aria-label="Close AI panel"
                title="Close"
              >
                <LuX size={16} aria-hidden />
              </button>
            </header>

            <div className="sm-tabs" role="tablist" aria-label="AI panel sections">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  className="sm-tab"
                  onClick={() => props.onTab(t.id)}
                >
                  {tab === t.id && (
                    <motion.span
                      layoutId="sm-tab-pill"
                      className="sm-tab-pill"
                      transition={{ duration: 0.3, ease: EASE }}
                    />
                  )}
                  <span className="relative">
                    {t.label}
                    {t.id === 'chat' && chat.busy && tab !== 'chat' && (
                      <span className="sm-tab-dot" />
                    )}
                  </span>
                </button>
              ))}
            </div>

            {tab === 'chat' ? (
              <ChatView
                turns={chat.turns}
                loaded={chat.loaded}
                busy={chat.busy}
                selectionCount={selection.count}
                showProvider={showProvider}
                onSend={props.onAsk}
                onCancel={chat.cancel}
                onClear={chat.clear}
                onFocus={props.onFocus}
                onInsert={props.onInsert}
                memoryOn={props.memoryOn}
                onForget={chat.forget}
                onManageMemory={props.onOpenSettings}
              />
            ) : (
              <div className="flex-1 overflow-y-auto px-4 py-3">
                {!selection.boardHasContent ? (
                  <>
                    <EmptyState />
                    <div className="mt-5 grid gap-2">{startActions}</div>
                  </>
                ) : (
                  <>
                    <div className="mb-3 flex items-center gap-2 text-[13px]">
                      <span
                        className={`inline-block h-2 w-2 rounded-full ${selection.count ? 'bg-sky-500' : 'bg-slate-400'}`}
                      />
                      <span className="font-medium">{scopeText}</span>
                      {selection.count === 0 && (
                        <span className="text-slate-500 dark:text-slate-400">
                          · select shapes to focus
                        </span>
                      )}
                    </div>

                    <div className="grid gap-2">
                      {PANEL_ACTIONS.map((a) => (
                        <button
                          key={a}
                          type="button"
                          className="sm-action"
                          disabled={busy}
                          onClick={() => props.onAction(a)}
                        >
                          <span className="sm-starter-title">{ACTION_TITLE[a]}</span>
                          <span className="sm-starter-hint">{ACTION_HINT[a]}</span>
                        </button>
                      ))}
                      {startActions}
                    </div>

                    {run && (
                      <RunView {...props} run={run} busy={busy} showProvider={showProvider} />
                    )}

                    {canUseOutput && (
                      <div className="mt-3 flex gap-2">
                        <button type="button" className="sm-btn" onClick={copy}>
                          {copied ? 'Copied ✓' : 'Copy'}
                        </button>
                        <button
                          type="button"
                          className="sm-btn"
                          onClick={() => props.onInsert(output)}
                        >
                          Insert on board
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

function EmptyState() {
  return (
    <div className="mt-10 px-2 text-center text-[14px] text-slate-500 dark:text-slate-400">
      <div className="sm-empty-icon">
        <LuPencilLine size={22} aria-hidden />
      </div>
      <p className="font-medium text-slate-700 dark:text-slate-200">
        Draw something, then select it and ask the AI.
      </p>
      <p className="mt-2">Flowcharts, mind maps, system diagrams and notes all work.</p>
    </div>
  );
}

function RunView({
  run,
  busy,
  showProvider,
  onFocus,
  onCancel,
}: Props & { run: AIRun; busy: boolean }) {
  return (
    <section className="mt-4 border-t border-black/10 pt-3 dark:border-white/10">
      <div className="mb-2 flex items-center justify-between text-[12px] text-slate-500 dark:text-slate-400">
        <span>
          {ACTION_LABELS[run.action]} · {run.scopeLabel}
        </span>
        {busy && (
          <button type="button" className="underline" onClick={onCancel}>
            Stop
          </button>
        )}
      </div>

      {run.action === 'find_gaps' ? (
        <IssueList run={run} onFocus={(ids) => onFocus(run.graph.refs, ids)} />
      ) : (
        run.text && (
          <AnswerMarkdown
            text={run.text}
            labelOf={(id) => run.graph.nodes.find((n) => n.shortId === id)?.label}
            onFocus={(ids) => onFocus(run.graph.refs, ids)}
          />
        )
      )}

      {busy && (
        <div className="mt-2">
          <Thinking
            phrases={THINKING_PHRASES[run.action]}
            status={run.statusMessage}
            writing={run.status === 'streaming'}
          />
        </div>
      )}

      {run.status === 'error' && run.error && <ErrorBox error={run.error} />}

      {showProvider && run.provider && (
        <p className="mt-3 text-[11px] text-slate-400 dark:text-slate-500">
          answered by {run.provider}
          {run.model ? ` · ${run.model}` : ''}
          {run.cached ? ' · from cache' : ''}
        </p>
      )}
    </section>
  );
}

function IssueList({ run, onFocus }: { run: AIRun; onFocus: (ids: string[]) => void }) {
  const done = run.status === 'done' || run.status === 'error';
  if (!run.issues.length) {
    return (
      <p className="text-[13px] text-slate-600 dark:text-slate-300">
        {done ? '✓ No problems found.' : 'No structural problems found so far.'}
      </p>
    );
  }
  return (
    <>
      <ul className="grid gap-2">
        {run.issues.map((issue, i) => (
          <li key={i}>
            <button
              type="button"
              className="sm-issue"
              onClick={() => issue.nodeIds.length && onFocus(issue.nodeIds)}
              disabled={!issue.nodeIds.length}
              title={issue.nodeIds.length ? 'Show on the board' : undefined}
            >
              <span
                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${SEVERITY_DOT[issue.severity]}`}
              />
              <span className="min-w-0 flex-1 text-left">
                <span className="block text-[13px] font-medium">{issue.message}</span>
                {issue.suggestion && (
                  <span className="mt-0.5 block text-[12px] text-slate-500 dark:text-slate-400">
                    {issue.suggestion}
                  </span>
                )}
              </span>
              <span className="sm-badge">{issue.source === 'check' ? 'instant' : 'AI'}</span>
            </button>
          </li>
        ))}
      </ul>
      {run.overall && <p className="mt-3 text-[13px] italic">{run.overall}</p>}
    </>
  );
}
