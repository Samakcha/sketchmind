import { LuX } from 'react-icons/lu';
import { useEffect, useRef, useState } from 'react';
import {
  IDEA_LIMITS,
  minIdeaLength,
  parseMindMap,
  parseQuestions,
  type PresetMode,
  type SharedMindMap,
} from '@sketchmind/shared';
import { getPrefs } from '../prefs';
import { memoryStore } from '../memory/store';
import { ModalBackdrop, ModalPanel } from '../ui/motion';
import { AIRequestError, askIdea } from './client';
import { Thinking } from './Thinking';

export interface IdeaPlan {
  idea: string;
  text: string;
  /** Set for a mind map: the map to draw (text is then unused). */
  map?: SharedMindMap;
  provider?: string;
  model?: string;
}

type Step =
  | { kind: 'idea' }
  | { kind: 'asking' }
  | { kind: 'questions'; questions: string[] }
  | { kind: 'planning' };

const ASKING = ['Reading your idea…', 'Working out what to ask…'];
const PLANNING = ['Thinking it through…', 'Laying out the steps…', 'Drawing the flow…'];
const MAPPING = ['Thinking about the topic…', 'Finding the main parts…', 'Drawing the map…'];

const COPY = {
  flow: {
    title: 'Start from an idea',
    intro:
      'Describe what you want to build or do. The AI may ask a couple of questions, then draws the next steps on your board as a flowchart you can edit.',
    placeholder: 'e.g. A small app where students in my hostel can swap textbooks',
    submit: 'Next',
  },
  mindmap: {
    title: 'Mind map from a topic',
    intro:
      'Name a topic, or describe what you are working on. The AI breaks it into parts and draws a mind map on your board that you can edit.',
    placeholder: 'e.g. Photosynthesis, or: planning my college fest',
    submit: 'Draw my mind map',
  },
} as const;

const errorText = (e: unknown) =>
  e instanceof AIRequestError ? e.message : 'Something went wrong. Please try again.';

/**
 * "Start from an idea" (or, with kind "mindmap", "Mind map from a topic": the user describes an idea, answers up to three
 * questions from the AI (or skips them), and gets back next steps and a
 * flowchart. `onPlan` receives the AI's whole answer.
 */
export function IdeaDialog({
  kind = 'flow',
  mode,
  boardId,
  onPlan,
  onClose,
}: {
  kind?: 'flow' | 'mindmap';
  mode: PresetMode;
  boardId: string;
  onPlan: (plan: IdeaPlan) => void;
  onClose: () => void;
}) {
  const [idea, setIdea] = useState('');
  const [step, setStep] = useState<Step>({ kind: 'idea' });
  const [answers, setAnswers] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      abort.current?.abort();
    };
  }, [onClose]);

  const memories = () =>
    getPrefs().memoryOn
      ? memoryStore.relevant(idea, boardId).catch(() => [] as string[])
      : Promise.resolve([] as string[]);

  const fresh = () => {
    abort.current?.abort();
    abort.current = new AbortController();
    return abort.current.signal;
  };

  const plan = async (questions: string[], given: string[]) => {
    setError(null);
    setStep({ kind: 'planning' });
    try {
      const pairs = questions
        .map((question, i) => ({ question, answer: (given[i] ?? '').trim() }))
        .filter((p) => p.answer);
      const r = await askIdea(
        {
          step: 'plan',
          idea: idea.trim(),
          mode,
          ...(pairs.length ? { answers: pairs } : {}),
          memories: await memories(),
        },
        fresh(),
      );
      if (!r.text.trim()) throw new Error('empty');
      onPlan({ idea: idea.trim(), ...r });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setError(errorText(e));
      setStep(questions.length ? { kind: 'questions', questions } : { kind: 'idea' });
    }
  };

  const mindMap = async () => {
    setError(null);
    setStep({ kind: 'planning' });
    try {
      const r = await askIdea(
        { step: 'plan', kind: 'mindmap', idea: idea.trim(), mode, memories: await memories() },
        fresh(),
      );
      const map = parseMindMap(r.text);
      if (!map) throw new Error('unusable');
      onPlan({ idea: idea.trim(), ...r, map });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setError(
        e instanceof AIRequestError
          ? e.message
          : "The AI's answer couldn't be drawn as a mind map. Please try again.",
      );
      setStep({ kind: 'idea' });
    }
  };

  const next = async () => {
    if (kind === 'mindmap') return mindMap();
    setError(null);
    setStep({ kind: 'asking' });
    let questions: string[];
    try {
      const r = await askIdea(
        { step: 'questions', idea: idea.trim(), mode, memories: await memories() },
        fresh(),
      );
      questions = parseQuestions(r.text);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      // A failed question step shouldn't block the plan: go straight to it.
      questions = [];
    }
    if (!questions.length) return plan([], []);
    setAnswers(questions.map(() => ''));
    setStep({ kind: 'questions', questions });
  };

  const tooShort = idea.trim().length < minIdeaLength(kind);
  const copy = COPY[kind];
  const working = step.kind === 'asking' || step.kind === 'planning';

  return (
    <ModalBackdrop onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <ModalPanel
        className="sm-modal sm-idea"
        role="dialog"
        aria-modal="true"
        aria-labelledby="idea-title"
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 id="idea-title" className="text-[17px] font-semibold">
            {copy.title}
          </h2>
          <button type="button" className="sm-icon-btn" onClick={onClose} aria-label="Close">
            <LuX size={16} aria-hidden />
          </button>
        </div>

        {step.kind === 'idea' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!tooShort) void next();
            }}
          >
            <p className="mb-3 text-[13px] opacity-75">{copy.intro}</p>
            <textarea
              className="sm-input sm-idea-text"
              autoFocus
              rows={kind === 'mindmap' ? 3 : 5}
              maxLength={IDEA_LIMITS.maxIdea}
              value={idea}
              placeholder={copy.placeholder}
              onChange={(e) => setIdea(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !tooShort) void next();
              }}
            />
            {error && <p className="sm-idea-error">{error}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="sm-btn" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="sm-btn-primary" disabled={tooShort}>
                {copy.submit}
              </button>
            </div>
          </form>
        )}

        {step.kind === 'questions' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void plan(step.questions, answers);
            }}
          >
            <p className="mb-3 text-[13px] opacity-75">
              A few quick questions so the plan fits. Leave any blank if you're not sure.
            </p>
            <div className="grid gap-3">
              {step.questions.map((q, i) => (
                <label key={q} className="block">
                  <span className="sm-field-label">{q}</span>
                  <input
                    className="sm-input"
                    autoFocus={i === 0}
                    maxLength={IDEA_LIMITS.maxAnswer}
                    value={answers[i] ?? ''}
                    onChange={(e) =>
                      setAnswers((a) => a.map((v, j) => (j === i ? e.target.value : v)))
                    }
                  />
                </label>
              ))}
            </div>
            {error && <p className="sm-idea-error">{error}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="sm-btn"
                onClick={() => void plan(step.questions, [])}
              >
                Skip questions
              </button>
              <button type="submit" className="sm-btn-primary">
                Draw my flow
              </button>
            </div>
          </form>
        )}

        {working && (
          <div className="py-4">
            <Thinking
              phrases={step.kind === 'asking' ? ASKING : kind === 'mindmap' ? MAPPING : PLANNING}
            />
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                className="sm-btn"
                onClick={() => {
                  abort.current?.abort();
                  setStep({ kind: 'idea' });
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </ModalPanel>
    </ModalBackdrop>
  );
}
