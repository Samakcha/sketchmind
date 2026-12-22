import { useCallback, useRef, useState } from 'react';
import {
  cheapGapChecks,
  mergeIssues,
  type AIAction,
  type BoardGraph,
  type Issue,
  type PresetMode,
} from '@sketchmind/shared';
import { AIRequestError, streamAI } from './client';

export type AIStatus = 'idle' | 'loading' | 'streaming' | 'done' | 'error';

export interface AIRun {
  action: AIAction;
  graph: BoardGraph;
  scopeLabel: string;
  status: AIStatus;
  /** Markdown for every action except find gaps. */
  text: string;
  /** Find gaps: instant code checks first, AI issues added when they arrive. */
  issues: Issue[];
  overall?: string;
  statusMessage?: string;
  provider?: string;
  model?: string;
  cached?: boolean;
  error?: { code: string; message: string; retryAfterSeconds?: number };
}

export const ACTION_LABELS: Record<AIAction, string> = {
  summarize: 'Summarize',
  explain: 'Explain the flow',
  find_gaps: 'Find gaps',
  tasks: 'Turn into tasks',
  document: 'Export as document',
  brief: 'Quick summary',
};

/** The actions with a button in the AI panel (the quick summary lives in the top bar). */
export const PANEL_ACTIONS: AIAction[] = ['summarize', 'explain', 'find_gaps', 'tasks', 'document'];

export function useAI() {
  const [run, setRun] = useState<AIRun | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const start = useCallback(async (action: AIAction, graph: BoardGraph, mode: PresetMode) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const count = graph.nodes.length;
    const scopeLabel = graph.wholeBoard ? 'Whole board' : `${count} item${count === 1 ? '' : 's'}`;
    const checks = action === 'find_gaps' ? cheapGapChecks(graph) : [];
    const base: AIRun = { action, graph, scopeLabel, status: 'loading', text: '', issues: checks };
    setRun(base);

    const update = (patch: Partial<AIRun> | ((r: AIRun) => Partial<AIRun>)) =>
      setRun((r) => {
        if (!r || abortRef.current !== controller) return r;
        return { ...r, ...(typeof patch === 'function' ? patch(r) : patch) };
      });

    try {
      await streamAI(
        { action, mode, graph },
        {
          onMeta: (m) =>
            update({
              provider: m.provider,
              ...(m.model ? { model: m.model } : {}),
              cached: !!m.cached,
            }),
          onStatus: (message) => update({ statusMessage: message }),
          onDelta: (t) => update((r) => ({ status: 'streaming', text: r.text + t })),
          onResult: (res) =>
            update({
              issues: mergeIssues(
                checks,
                res.issues.map((i) => ({ ...i, source: 'ai' as const })),
              ),
              overall: res.overall,
            }),
        },
        controller.signal,
      );
      update({ status: 'done', statusMessage: undefined });
    } catch (e) {
      if (controller.signal.aborted) return;
      const err =
        e instanceof AIRequestError
          ? {
              code: e.code,
              message: e.message,
              ...(e.retryAfterSeconds !== undefined
                ? { retryAfterSeconds: e.retryAfterSeconds }
                : {}),
            }
          : { code: 'unknown', message: 'Something went wrong. Try again.' };
      update({ status: 'error', error: err, statusMessage: undefined });
    }
  }, []);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRun((r) =>
      r && (r.status === 'loading' || r.status === 'streaming') ? { ...r, status: 'done' } : r,
    );
  }, []);

  const clear = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRun(null);
  }, []);

  return { run, start, cancel, clear };
}
