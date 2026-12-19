import { highlightAnswer } from "../sample";

export function AnswerView({ question, answer, quotes }: { question: string; answer: string; quotes: string[] }) {
  const parts = highlightAnswer(answer, quotes);
  return (
    <>
      <div className="rounded-md bg-surface-2 px-3.5 py-3">
        <div className="text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-muted">Question</div>
        <p className="mt-1">{question}</p>
      </div>
      <div>
        <div className="text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-muted">Answer</div>
        <p className="mt-1.5 text-[1.0625rem] leading-[1.7]">
          {parts.map((p, i) =>
            p.mark ? (
              <mark key={i} className="rounded-[4px] bg-mark px-0.5 text-ink">
                {p.text}
              </mark>
            ) : (
              <span key={i}>{p.text}</span>
            ),
          )}
        </p>
      </div>
      <p className="mt-auto flex items-center gap-2 pt-2 text-[0.8125rem] text-muted">
        <mark className="inline-block size-3 rounded-[3px] bg-mark" aria-hidden="true" />
        Highlighted text is the evidence behind a score.
      </p>
    </>
  );
}
