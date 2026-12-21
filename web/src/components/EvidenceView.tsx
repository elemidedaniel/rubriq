import { Fragment, useMemo } from "react";
import { buildSegments, type Span } from "../api/highlight";
import type { CriterionResult } from "../api/types";

/** The answer that was scored, with every verified quote highlighted. Choose a criterion to see only its quotes. */
export function EvidenceView({
  answer,
  results,
  titles,
  activeId,
  onActive,
}: {
  answer: string;
  results: CriterionResult[];
  titles: Record<string, string>;
  activeId: string | null;
  onActive: (id: string | null) => void;
}) {
  const spans = useMemo<Span[]>(
    () =>
      results.flatMap((r) =>
        r.evidence.flatMap((e) => (e.verified && e.start !== null && e.end !== null ? [{ start: e.start, end: e.end, id: r.criterion_id }] : [])),
      ),
    [results],
  );
  const segments = useMemo(() => buildSegments(answer, spans), [answer, spans]);
  const withEvidence = results.filter((r) => spans.some((s) => s.id === r.criterion_id));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Show quotes for">
        <button type="button" aria-pressed={activeId === null} onClick={() => onActive(null)} className={chip(activeId === null)}>
          All quotes
        </button>
        {withEvidence.map((r) => (
          <button key={r.criterion_id} type="button" aria-pressed={activeId === r.criterion_id} onClick={() => onActive(activeId === r.criterion_id ? null : r.criterion_id)} className={chip(activeId === r.criterion_id)}>
            {titles[r.criterion_id] ?? r.criterion_id}
          </button>
        ))}
      </div>
      <p className="m-0 whitespace-pre-wrap break-words rounded-md border border-line bg-surface-2 p-4 text-[0.9375rem] leading-[1.75]" data-testid="evidence-text">
        {segments.map((s, i) => {
          const on = s.ids.length > 0 && (activeId === null || s.ids.includes(activeId));
          return on ? (
            <mark key={i} className="rounded-sm bg-mark px-0.5 text-ink">
              {s.text}
            </mark>
          ) : (
            <Fragment key={i}>{s.text}</Fragment>
          );
        })}
      </p>
      {spans.length === 0 && <p className="m-0 text-[0.8125rem] text-muted">No quotes from the answer were checked for this result.</p>}
    </div>
  );
}

const chip = (on: boolean) =>
  "rounded-full border px-3 py-1 text-[0.8125rem] font-medium transition-colors " +
  (on ? "border-accent bg-accent text-on-accent" : "border-line-strong text-muted hover:text-ink");
