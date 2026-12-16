import { useMemo, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** Markdown where [n3]-style refs become chips that select the node on the canvas. */
export function AnswerMarkdown({
  text,
  labelOf,
  onFocus,
}: {
  text: string;
  /** Label of a short id, for the link tooltip. */
  labelOf: (id: string) => string | undefined;
  onFocus: (ids: string[]) => void;
}) {
  const md = useMemo(
    () =>
      text
        // "[n9, n11]" → one chip per id
        .replace(/\[((?:[nag]\d+)(?:\s*,\s*[nag]\d+)+)\](?!\()/g, (_, ids: string) =>
          ids
            .split(/\s*,\s*/)
            .map((id) => `[${id}](#ref-${id})`)
            .join(' '),
        )
        .replace(/\[((?:n|a|g)\d+)\](?!\()/g, '[$1](#ref-$1)'),
    [text],
  );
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

export interface AIError {
  code: string;
  message: string;
  retryAfterSeconds?: number;
}

export function ErrorBox({ error }: { error: AIError }) {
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
