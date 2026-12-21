import { Field, inputCls, Segmented } from "./ui";

export const MAX_ANSWER = 50_000;

export function AnswerEditor({
  question,
  answer,
  reference,
  runs,
  error,
  onChange,
}: {
  question: string;
  answer: string;
  reference: string;
  runs: number;
  error: string | null;
  onChange: (p: { question?: string; answer?: string; reference?: string; runs?: number }) => void;
}) {
  const over = answer.length > MAX_ANSWER;
  return (
    <div className="flex flex-col gap-4">
      <Field label="Question or task" hint="Optional. What was the AI asked?">
        {(id, d) => <textarea id={id} aria-describedby={d} rows={2} className={inputCls} value={question} onChange={(e) => onChange({ question: e.target.value })} />}
      </Field>
      <Field label="Answer to score" error={error ?? (over ? `The answer is over the ${MAX_ANSWER.toLocaleString()} character limit.` : undefined)}>
        {(id, d) => (
          <>
            <textarea
              id={id}
              aria-describedby={d}
              aria-invalid={Boolean(error) || over}
              rows={11}
              className={`${inputCls} min-h-[14rem] leading-relaxed`}
              value={answer}
              placeholder="Paste the AI answer here."
              onChange={(e) => onChange({ answer: e.target.value })}
            />
            <p className="m-0 text-right font-mono text-[0.75rem] text-muted" aria-live="off">
              {answer.length.toLocaleString()} / {MAX_ANSWER.toLocaleString()}
            </p>
          </>
        )}
      </Field>
      <details className="rounded-md border border-line px-3 py-2" open={reference.length > 0}>
        <summary className="cursor-pointer text-[0.8125rem] font-medium text-muted">Reference answer (optional)</summary>
        <div className="mt-3">
          <Field label="Reference" hint="A known-good answer the AI can compare against.">
            {(id, d) => <textarea id={id} aria-describedby={d} rows={4} className={inputCls} value={reference} onChange={(e) => onChange({ reference: e.target.value })} />}
          </Field>
        </div>
      </details>
      <div className="flex flex-col gap-1.5">
        <span className="text-[0.8125rem] font-medium">Judge each criterion</span>
        <Segmented
          name="runs"
          label="Number of runs"
          value={runs}
          onChange={(v) => onChange({ runs: v })}
          options={[
            { value: 1, label: "1 time" },
            { value: 3, label: "3 times" },
            { value: 5, label: "5 times" },
          ]}
        />
        <p className="m-0 text-[0.8125rem] text-muted">More runs give steadier scores and show where the AI is unsure. They take longer.</p>
      </div>
    </div>
  );
}
