import { useId, useState } from "react";
import type { Criterion, CriterionResult } from "../api/types";
import { formatScore } from "../state/outcome";
import { Button, inputCls } from "./ui";

const options = (kind: Criterion["kind"]): (number | null)[] => (kind === "scale" ? [1, 2, 3, 4, 5, null] : [1, 0, null]);

/** Agree with the AI, change its score with a note, or undo. The AI's own score is always kept. */
export function ReviewControls({
  criterion,
  result,
  busy,
  onReview,
}: {
  criterion: Criterion;
  result: CriterionResult;
  busy: boolean;
  onReview: (override: { score: number | null; note: string } | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  // null is a real choice ("Not applicable"), so it must not fall through to another score
  const current = result.override ? result.override.score : result.error ? options(criterion.kind)[0] : result.score;
  const [score, setScore] = useState<string>(String(current));
  const [note, setNote] = useState(result.override?.note ?? "");
  const sid = useId();
  const nid = useId();
  const scored = !(result.error && !result.override) && result.score !== null;
  const reviewed = result.override !== null;

  if (editing) {
    return (
      <form
        className="flex flex-col gap-2 rounded-md border border-line bg-surface-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          onReview({ score: score === "null" ? null : Number(score), note: note.trim() });
          setEditing(false);
        }}
      >
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={sid} className="text-[0.8125rem] font-medium">
              Your score
            </label>
            <select id={sid} className={`${inputCls} w-auto`} value={score} onChange={(e) => setScore(e.target.value)}>
              {options(criterion.kind).map((o) => (
                <option key={String(o)} value={String(o)}>
                  {formatScore(criterion.kind, o)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-0 flex-1 basis-48 flex-col gap-1">
            <label htmlFor={nid} className="text-[0.8125rem] font-medium">
              Note (optional)
            </label>
            <input id={nid} className={inputCls} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Why you changed it" />
          </div>
        </div>
        <div className="flex gap-2">
          <Button type="submit" size="sm" variant="primary" disabled={busy}>
            Save my score
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {!reviewed && scored && (
        <Button size="sm" disabled={busy} onClick={() => onReview({ score: result.score, note: "" })} aria-label={`Agree with the AI on ${criterion.title}`}>
          Agree
        </Button>
      )}
      <Button size="sm" disabled={busy} onClick={() => setEditing(true)} aria-label={`${reviewed ? "Edit review of" : "Change score for"} ${criterion.title}`}>
        {reviewed ? "Edit review" : "Change"}
      </Button>
      {reviewed && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => onReview(null)} aria-label={`Undo review of ${criterion.title}`}>
          Undo review
        </Button>
      )}
      {reviewed && result.override?.score === result.score && <span className="text-[0.75rem] text-pass">Agreed with the AI</span>}
      {reviewed && result.override?.score !== result.score && (
        <span className="text-[0.75rem] text-muted">
          AI gave {result.error && result.score === null ? "no score" : formatScore(criterion.kind, result.score)}
        </span>
      )}
    </div>
  );
}
