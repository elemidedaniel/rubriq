import type { Candidate } from "../state/storage";
import { MAX_ANSWER } from "./AnswerEditor";
import { PlusIcon, TrashIcon } from "./icons";
import { Button, Field, IconButton, inputCls, Segmented } from "./ui";

export const MIN_CANDIDATES = 2;
export const MAX_CANDIDATES = 4;
export const nextLabel = (list: Candidate[]): string => {
  for (const l of "ABCDEFGH") if (!list.some((c) => c.label === l)) return l;
  return `Answer ${list.length + 1}`;
};

/** Two to four answers to the same question, judged with the same rubric. */
export function CompareAnswers({
  question,
  reference,
  runs,
  candidates,
  error,
  onChange,
  onCandidates,
}: {
  question: string;
  reference: string;
  runs: number;
  candidates: Candidate[];
  error: string | null;
  onChange: (p: { question?: string; reference?: string; runs?: number }) => void;
  onCandidates: (c: Candidate[]) => void;
}) {
  const set = (i: number, patch: Partial<Candidate>) => onCandidates(candidates.map((c, k) => (k === i ? { ...c, ...patch } : c)));
  return (
    <div className="flex flex-col gap-4">
      <Field label="Question or task" hint="Optional. What was each AI asked?">
        {(id, d) => <textarea id={id} aria-describedby={d} rows={2} className={inputCls} value={question} onChange={(e) => onChange({ question: e.target.value })} />}
      </Field>

      <ol className="m-0 flex list-none flex-col gap-3 p-0" aria-label="Answers to compare">
        {candidates.map((c, i) => (
          <li key={i} className="flex flex-col gap-2 rounded-md border border-line bg-surface p-3.5" data-testid="candidate">
            <div className="flex items-end gap-2">
              <div className="w-40">
                <Field label={`Name of answer ${i + 1}`}>
                  {(id) => <input id={id} className={inputCls} value={c.label} maxLength={40} onChange={(e) => set(i, { label: e.target.value })} />}
                </Field>
              </div>
              <span className="flex-1" />
              <IconButton label={`Remove answer ${c.label || i + 1}`} disabled={candidates.length <= MIN_CANDIDATES} onClick={() => onCandidates(candidates.filter((_, k) => k !== i))}>
                <TrashIcon />
              </IconButton>
            </div>
            <Field label={`Answer ${c.label || i + 1}`}>
              {(id) => (
                <>
                  <textarea id={id} rows={6} className={`${inputCls} leading-relaxed`} value={c.answer} placeholder="Paste this answer here." onChange={(e) => set(i, { answer: e.target.value })} />
                  <p className="m-0 text-right font-mono text-[0.75rem] text-muted">
                    {c.answer.length.toLocaleString()} / {MAX_ANSWER.toLocaleString()}
                  </p>
                </>
              )}
            </Field>
          </li>
        ))}
      </ol>
      {candidates.length < MAX_CANDIDATES && (
        <div>
          <Button size="sm" onClick={() => onCandidates([...candidates, { label: nextLabel(candidates), answer: "" }])}>
            <PlusIcon /> Add another answer
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="m-0 text-[0.8125rem] text-fail">
          {error}
        </p>
      )}

      <details className="rounded-md border border-line px-3 py-2" open={reference.length > 0}>
        <summary className="cursor-pointer text-[0.8125rem] font-medium text-muted">Reference answer (optional)</summary>
        <div className="mt-3">
          <Field label="Reference" hint="A known-good answer all of them are compared against.">
            {(id, d) => <textarea id={id} aria-describedby={d} rows={4} className={inputCls} value={reference} onChange={(e) => onChange({ reference: e.target.value })} />}
          </Field>
        </div>
      </details>
      <div className="flex flex-col gap-1.5">
        <span className="text-[0.8125rem] font-medium">Judge each criterion</span>
        <Segmented
          name="compare-runs"
          label="Number of runs"
          value={runs}
          onChange={(v) => onChange({ runs: v })}
          options={[
            { value: 1, label: "1 time" },
            { value: 3, label: "3 times" },
          ]}
        />
        <p className="m-0 text-[0.8125rem] text-muted">Every answer is judged on every criterion, so comparing four answers takes four times as long.</p>
      </div>
    </div>
  );
}
