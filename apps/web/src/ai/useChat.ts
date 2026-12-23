import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CHAT_LIMITS,
  extractMemories,
  extractMindMap,
  mindMapToMarkdown,
  type BoardGraph,
  type ChatMessage,
  type PresetMode,
  type SharedMindMap,
} from '@sketchmind/shared';
import { loadChat, newBoardId, saveChat, type StoredChatMessage } from '../boards/db';
import { memoryStore } from '../memory/store';
import { getPrefs } from '../prefs';
import { AIRequestError, streamChat } from './client';

export interface ChatTurn extends StoredChatMessage {
  status?: 'loading' | 'streaming';
  /** A mind map is being written and drawn. */
  drawing?: boolean;
  error?: { code: string; message: string; retryAfterSeconds?: number };
}

/** Longest question the input box accepts. */
export const MAX_QUESTION_CHARS = 4000;

export const scopeLabelOf = (graph: BoardGraph) => {
  const n = graph.nodes.length;
  return graph.wholeBoard ? 'Whole board' : `${n} item${n === 1 ? '' : 's'}`;
};

/**
 * Turn the saved conversation into what the server expects: no empty or failed turns,
 * roles alternating (back-to-back turns of one role are joined), within the size limits.
 */
export function toHistory(turns: StoredChatMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const t of turns) {
    const content = t.content.trim();
    if (!content) continue;
    const last = out[out.length - 1];
    if (last && last.role === t.role) last.content = `${last.content}\n\n${content}`;
    else out.push({ role: t.role, content });
  }
  for (const m of out) {
    if (m.content.length > CHAT_LIMITS.maxMessageChars)
      m.content = m.content.slice(-CHAT_LIMITS.maxMessageChars);
  }
  const kept = out.slice(-CHAT_LIMITS.maxMessages);
  while (kept.length > 1 && kept[0]!.role !== 'user') kept.shift();
  return kept;
}

/** What gets saved: everything except failed answers that never got any text. */
const forStorage = (turns: ChatTurn[]): StoredChatMessage[] =>
  turns
    .filter((t) => t.role === 'user' || t.content.trim())
    .map(({ status: _s, error: _e, drawing: _d, ...t }) => t);

export interface SendOptions {
  /** The answer is a summary of the whole board: remember it as this board's summary. */
  boardSummary?: boolean;
  /** Draws a mind map the user asked for. Without it, the map only shows as an outline. */
  onMindMap?: (map: SharedMindMap) => Promise<void>;
}

/** The assistant conversation for one board, kept in IndexedDB with the board. */
export function useChat(boardId: string) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [loaded, setLoaded] = useState(false);
  const turnsRef = useRef<ChatTurn[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const commit = useCallback(
    (next: ChatTurn[] | ((t: ChatTurn[]) => ChatTurn[]), persist = false) => {
      const value = typeof next === 'function' ? next(turnsRef.current) : next;
      turnsRef.current = value;
      setTurns(value);
      if (persist) void saveChat(boardId, forStorage(value));
    },
    [boardId],
  );

  useEffect(() => {
    let live = true;
    abortRef.current?.abort();
    abortRef.current = null;
    turnsRef.current = [];
    setTurns([]);
    setLoaded(false);
    void loadChat(boardId)
      .catch(() => [])
      .then((messages) => {
        if (!live) return;
        turnsRef.current = messages;
        setTurns(messages);
        setLoaded(true);
      });
    return () => {
      live = false;
      abortRef.current?.abort();
    };
  }, [boardId]);

  const send = useCallback(
    async (
      question: string,
      graph: BoardGraph,
      mode: PresetMode,
      boardName?: string,
      opts: SendOptions = {},
    ) => {
      const text = question.trim().slice(0, MAX_QUESTION_CHARS);
      if (!text) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const now = Date.now();
      const scopeLabel = scopeLabelOf(graph);
      const labels = Object.fromEntries(graph.nodes.map((n) => [n.shortId, n.label]));
      const user: ChatTurn = {
        id: newBoardId(),
        role: 'user',
        content: text,
        createdAt: now,
        scopeLabel,
      };
      const answerId = newBoardId();
      const answer: ChatTurn = {
        id: answerId,
        role: 'assistant',
        content: '',
        createdAt: now,
        scopeLabel,
        refs: graph.refs,
        labels,
        status: 'loading',
      };
      const history = toHistory([...turnsRef.current, user]);
      commit((t) => [...t, user, answer], true);

      // Built-in memory: send what's relevant, and let the AI mark new things to keep.
      const memoryOn = getPrefs().memoryOn;
      const memories = memoryOn ? await memoryStore.relevant(text, boardId).catch(() => []) : [];
      let raw = '';

      const patch = (
        p: Partial<ChatTurn> | ((t: ChatTurn) => Partial<ChatTurn>),
        persist = false,
      ) =>
        commit(
          (all) =>
            all.map((t) =>
              t.id === answerId ? { ...t, ...(typeof p === 'function' ? p(t) : p) } : t,
            ),
          persist,
        );

      try {
        await streamChat(
          {
            mode,
            graph,
            messages: history,
            ...(boardName ? { boardName } : {}),
            ...(memories.length ? { memories } : {}),
            remember: memoryOn,
          },
          {
            onMeta: (m) => patch({ provider: m.provider, ...(m.model ? { model: m.model } : {}) }),
            onDelta: (d) => {
              if (abortRef.current !== controller) return;
              raw += d;
              const { text: shown, drawing } = extractMindMap(extractMemories(raw).clean);
              patch({ status: 'streaming', content: shown, drawing });
            },
          },
          controller.signal,
        );
        if (abortRef.current === controller) {
          abortRef.current = null;
          const { clean, facts } = extractMemories(raw);
          const answer = extractMindMap(clean);
          if (answer.map) {
            await opts.onMindMap?.(answer.map).catch(() => {});
            // The outline stays in the chat, so follow-up questions have the map as context.
            const content = `${answer.text}\n\n${mindMapToMarkdown(answer.map)}`.trim();
            patch({ status: undefined, drawing: false, content }, true);
          } else if (answer.drawing) {
            const error = {
              code: 'invalid_output',
              message: "The mind map came back garbled, so it wasn't drawn. Please try again.",
            };
            patch({ status: undefined, drawing: false, content: answer.text, error }, true);
          } else {
            patch({ status: undefined, drawing: false, content: clean }, true);
          }
          if (memoryOn) {
            const added = await memoryStore.addFacts(facts).catch(() => []);
            if (added.length)
              patch({ remembered: added.map((m) => ({ id: m.id, text: m.text })) }, true);
            if (opts.boardSummary && clean)
              void memoryStore.setBoardSummary(boardId, boardName ?? '', clean).catch(() => {});
          }
        }
      } catch (e) {
        if (controller.signal.aborted) return;
        abortRef.current = null;
        const error =
          e instanceof AIRequestError
            ? {
                code: e.code,
                message: e.message,
                ...(e.retryAfterSeconds !== undefined
                  ? { retryAfterSeconds: e.retryAfterSeconds }
                  : {}),
              }
            : { code: 'unknown', message: 'Something went wrong. Try again.' };
        patch((t) => ({ status: undefined, drawing: false, error, partial: !!t.content }), true);
      }
    },
    [commit, boardId],
  );

  /**
   * Carry a summary from the top bar into the chat, at the end of the
   * conversation: the request as a question and the summary as its answer, so
   * follow-up questions have it as context. Called again with the same id while
   * the summary is still being written, to keep the answer in step.
   */
  const addSummary = useCallback(
    (
      id: string,
      content: string,
      opts: {
        refs: Record<string, string>;
        labels: Record<string, string>;
        streaming: boolean;
        provider?: string;
        model?: string;
        /** The user turn shown above it. Defaults to the board summary's. */
        question?: string;
        scopeLabel?: string;
      },
    ) => {
      const scopeLabel = opts.scopeLabel ?? 'Whole board';
      const status = opts.streaming ? ('streaming' as const) : undefined;
      const extra = {
        ...(opts.provider ? { provider: opts.provider } : {}),
        ...(opts.model ? { model: opts.model } : {}),
      };
      commit((all) => {
        if (all.some((t) => t.id === id))
          return all.map((t) => (t.id === id ? { ...t, content, status, ...extra } : t));
        const now = Date.now();
        return [
          ...all,
          {
            id: `${id}-q`,
            role: 'user',
            content: opts.question ?? 'Summarize the whole board.',
            createdAt: now,
            scopeLabel,
          },
          {
            id,
            role: 'assistant',
            content,
            createdAt: now,
            scopeLabel,
            refs: opts.refs,
            labels: opts.labels,
            status,
            ...extra,
          },
        ];
      }, !opts.streaming);
    },
    [commit],
  );

  /** Forget a memory an answer added ("Remembered: … · Undo"). */
  const forget = useCallback(
    (turnId: string, memoryId: string) => {
      void memoryStore.remove(memoryId);
      commit(
        (all) =>
          all.map((t) =>
            t.id === turnId
              ? { ...t, remembered: t.remembered?.filter((m) => m.id !== memoryId) }
              : t,
          ),
        true,
      );
    },
    [commit],
  );

  /** Stop the answer being written; keep whatever arrived. */
  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    commit(
      (all) =>
        all
          .filter((t) => !(t.status && !t.content))
          .map((t) => (t.status ? { ...t, status: undefined, drawing: false, partial: true } : t)),
      true,
    );
  }, [commit]);

  const clear = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    commit([], true);
  }, [commit]);

  const busy = turns.some((t) => t.status);
  return { turns, loaded, busy, send, cancel, clear, forget, addSummary };
}
