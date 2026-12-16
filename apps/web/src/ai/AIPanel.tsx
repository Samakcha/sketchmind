import { useMemo, useState, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { AIAction, BoardGraph, Issue, PresetMode } from '@sketchmind/shared';
import { ACTION_LABELS, type AIRun } from './useAI';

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
  onFocus: (graph: BoardGraph, shortIds: string[]) => void;
  onInsert: (text: string) => void;
  onOpenSettings: () => void;
}

const MODE_LABEL: Record<PresetMode, string> = {
  general: 'General',
  student: 'Student',
  developer: 'Developer',
  product: 'Product / team',
};

const ACTION_HINT: Record<AIAction, string> = {
  summarize: 'TL;DR plus a few bullets',
  explain: 'Walk through the arrows step by step',
  find_gaps: 'Missing branches, dead ends, loose arrows',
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
  const { open, onClose, selection, run, mode, showProvider } = props;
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

  if (!open) return null;

  return (
    <aside className="sm-panel" aria-label="AI panel">
      <header className="flex items-center justify-between gap-2 border-b border-black/10 px-4 py-3 dark:border-white/10">
        <div className="flex items-center gap-2">
          <span className="text-lg">✨</span>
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
          ✕
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-3">
        {!selection.boardHasContent ? (
          <EmptyState />
        ) : (
          <>
            <div className="mb-3 flex items-center gap-2 text-[13px]">
              <span
                className={`inline-block h-2 w-2 rounded-full ${selection.count ? 'bg-sky-500' : 'bg-slate-400'}`}
              />
              <span className="font-medium">{scopeText}</span>
              {selection.count === 0 && (
                <span className="text-slate-500 dark:text-slate-400">· select shapes to focus</span>
              )}
            </div>

            <div className="grid gap-2">
              {(Object.keys(ACTION_LABELS) as AIAction[]).map((a) => (
                <button
                  key={a}
                  type="button"
                  className="sm-action"
                  disabled={busy}
                  onClick={() => props.onAction(a)}
                >
                  <span className="font-medium">
                    {ACTION_LABELS[a]}
                    {selection.count === 0 && a === 'summarize' ? ' whole board' : ''}
                  </span>
                  <span className="text-[12px] text-slate-500 dark:text-slate-400">
                    {ACTION_HINT[a]}
                  </span>
                </button>
              ))}
            </div>

            {run && <RunView {...props} run={run} busy={busy} showProvider={showProvider} />}

            {canUseOutput && (
              <div className="mt-3 flex gap-2">
                <button type="button" className="sm-btn" onClick={copy}>
                  {copied ? 'Copied ✓' : 'Copy'}
                </button>
                <button type="button" className="sm-btn" onClick={() => props.onInsert(output)}>
                  Insert on board
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

function EmptyState() {
  return (
    <div className="mt-10 px-2 text-center text-[14px] text-slate-500 dark:text-slate-400">
      <div className="mb-3 text-3xl">✏️</div>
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
        <IssueList run={run} onFocus={(ids) => onFocus(run.graph, ids)} />
      ) : (
        run.text && (
          <AnswerMarkdown
            text={run.text}
            graph={run.graph}
            onFocus={(ids) => onFocus(run.graph, ids)}
          />
        )
      )}

      {busy && (
        <div className="mt-2 flex items-center gap-2 text-[13px] text-slate-500 dark:text-slate-400">
          <span className="sm-spinner" aria-hidden />
          {run.statusMessage ?? (run.status === 'loading' ? 'Thinking…' : 'Writing…')}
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

function ErrorBox({ error }: { error: NonNullable<AIRun['error']> }) {
  const rate = error.code === 'rate_limited';
  return (
    <div
      role="alert"
      className={`mt-3 rounded-lg px-3 py-2 text-[13px] ${
        rate
          ? 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200'
          : 'bg-red-100 text-red-900 dark:bg-red-500/15 dark:text-red-200'
      }`}
    >
      <p className="font-medium">{rate ? '⏳ Rate limit reached' : 'Something went wrong'}</p>
      <p className="mt-0.5">{error.message}</p>
    </div>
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

/** Markdown where [n3]-style refs become chips that select the node on the canvas. */
function AnswerMarkdown({
  text,
  graph,
  onFocus,
}: {
  text: string;
  graph: BoardGraph;
  onFocus: (ids: string[]) => void;
}) {
  const md = useMemo(() => text.replace(/\[((?:n|a|g)\d+)\](?!\()/g, '[$1](#ref-$1)'), [text]);
  const labelOf = (id: string) => graph.nodes.find((n) => n.shortId === id)?.label;
  return (
    <div className="sm-markdown">
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }: { href?: string; children?: ReactNode }) => {
            if (href?.startsWith('#ref-')) {
              const id = href.slice(5);
              const label = labelOf(id);
              return (
                <button
                  type="button"
                  className="sm-ref"
                  onClick={() => onFocus([id])}
                  title={label ? `Show “${label}” on the board` : 'Show on the board'}
                >
                  {id}
                </button>
              );
            }
            return (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            );
          },
        }}
      >
        {md}
      </Markdown>
    </div>
  );
}
