import { explain } from "../api/client";
import type { Criterion, Evaluation } from "../api/types";
import { AlertIcon, CheckIcon, CrossIcon } from "./icons";
import { ReviewControls } from "./ReviewControls";
import { ScoreRing } from "./ScoreRing";
import { Button, Tag } from "./ui";

import { isUnchecked, outcomeOf, scoreText, uncheckedIds, type Outcome } from "../state/outcome";

export { outcomeOf, scoreText };
export type { Outcome };

const OUTCOME = {
  pass: { icon: <CheckIcon />, text: "text-pass", word: "Pass" },
  fail: { icon: <CrossIcon />, text: "text-fail", word: "Fail" },
  na: { icon: <span aria-hidden="true">–</span>, text: "text-muted", word: "Not applicable" },
  error: { icon: <AlertIcon />, text: "text-warn", word: "Not scored" },
} as const;

export type RunState =
  | { status: "idle" }
  | { status: "running"; done: number; total: number; waiting?: number }
  | { status: "error"; error: unknown }
  | { status: "done" };

export function ResultsView({
  run,
  evaluation,
  criteria,
  activeId,
  stale,
  onShow,
  onSettings,
  onExample,
  onRetry,
  onReview,
  onExport,
  reviewing = false,
  reviewError = null,
}: {
  run: RunState;
  evaluation: Evaluation | null;
  criteria: Criterion[];
  activeId: string | null;
  stale: boolean;
  onShow: (id: string) => void;
  onSettings: () => void;
  onExample: () => void;
  onRetry: () => void;
  onReview?: (id: string, override: { score: number | null; note: string } | null) => void;
  onExport?: (kind: "html" | "md" | "json") => void;
  reviewing?: boolean;
  reviewError?: string | null;
}) {
  if (run.status === "running") {
    const pct = run.total ? Math.round((run.done / run.total) * 100) : 0;
    return (
      <div className="flex flex-col gap-3 py-6" aria-busy="true">
        <p className="m-0 font-medium">
          Scoring… {run.done} of {run.total} criteria
        </p>
        {run.waiting ? (
          <p role="status" className="m-0 text-[0.875rem] text-muted">
            Groq's free limit was reached. Continuing by itself in about {run.waiting} s, so keep this page open.
          </p>
        ) : null}
        <div role="progressbar" aria-label="Scoring progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-2 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.max(pct, 4)}%` }} />
        </div>
        <p className="m-0 text-[0.8125rem] text-muted">Each criterion gets its own score, reason and quotes from the answer.</p>
      </div>
    );
  }

  if (run.status === "error") {
    const e = explain(run.error);
    return (
      <div role="alert" className="flex flex-col gap-3 rounded-md border border-fail/60 bg-surface-2 p-4">
        <p className="m-0 flex items-center gap-2 font-semibold text-fail">
          <AlertIcon /> {e.title}
        </p>
        {e.hint && <p className="m-0 text-[0.875rem]">{e.hint}</p>}
        <div className="flex flex-wrap gap-2">
          {e.openSettings && <Button variant="primary" onClick={onSettings}>Open settings</Button>}
          <Button onClick={onRetry}>Try again</Button>
        </div>
      </div>
    );
  }

  if (!evaluation) {
    return (
      <div className="flex flex-col gap-4 py-2">
        <p className="m-0 text-[1.0625rem] font-semibold">Score an answer in three steps</p>
        <ol className="m-0 flex list-decimal flex-col gap-1.5 pl-5 text-[0.9375rem] text-muted">
          <li>List what a good answer must do (the rubric).</li>
          <li>Paste the AI answer you want to check.</li>
          <li>Press Score. Every point comes with evidence from the answer.</li>
        </ol>
        <div>
          <Button onClick={onExample}>Load the example</Button>
        </div>
      </div>
    );
  }

  const demo = evaluation.meta?.judge.startsWith("mock") ?? false;
  const byId = new Map(criteria.map((c) => [c.id, c]));
  const titles = (ids: string[]) => ids.map((id) => byId.get(id)?.title ?? id).join(", ");
  const unverified = uncheckedIds(evaluation.results);
  return (
    <div className="flex flex-col gap-5">
      {stale && (
        <p className="m-0 rounded-md border border-warn/60 bg-surface-2 px-3 py-2 text-[0.8125rem]" role="status">
          You changed the rubric or answer after this score. Press Score to update it.
        </p>
      )}
      {demo && (
        <p className="m-0 rounded-md border border-warn/60 bg-surface-2 px-3 py-2 text-[0.8125rem]" role="status">
          <strong>Demo judge:</strong> these scores are made up. Pick Groq in Settings for a real judgement.
        </p>
      )}

      <div className="flex items-center gap-5">
        <ScoreRing value={evaluation.overall_display} verdict={evaluation.verdict} partial={evaluation.incomplete} />
        <div className="min-w-0">
          <p className="m-0 text-[1.375rem] font-semibold leading-tight">{evaluation.verdict}</p>
          <p className="m-0 mt-1 text-[0.8125rem] text-muted">{evaluation.rubric_name}</p>
        </div>
      </div>

      {evaluation.agreement.reviewed > 0 && (
        <p className="m-0 text-[0.875rem]" role="status">
          You agreed with the AI on {evaluation.agreement.agreed} of {evaluation.agreement.reviewed} reviewed criteri{evaluation.agreement.reviewed === 1 ? "on" : "a"}.
        </p>
      )}
      {reviewError && (
        <p role="alert" className="m-0 rounded-md border border-fail/60 bg-surface-2 px-3 py-2 text-[0.8125rem]">
          {reviewError}
        </p>
      )}
      {onExport && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Share this result">
          <Button size="sm" onClick={() => onExport("html")}>
            Download report
          </Button>
          <Button size="sm" onClick={() => onExport("md")}>
            Copy as Markdown
          </Button>
          <Button size="sm" onClick={() => onExport("json")}>
            Export JSON
          </Button>
        </div>
      )}

      {(evaluation.cap_causes.length > 0 || evaluation.incomplete || evaluation.low_confidence || unverified.length > 0) && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[0.875rem]">
          {evaluation.cap_causes.length > 0 && (
            <li className="rounded-md border border-fail/60 bg-surface-2 px-3 py-2">
              A critical criterion failed ({titles(evaluation.cap_causes)}), so the verdict is Fail{evaluation.capped ? " and the score was capped at 40" : ""}.
            </li>
          )}
          {evaluation.incomplete && (
            <li className="rounded-md border border-warn/60 bg-surface-2 px-3 py-2">
              {evaluation.unscored.length} criterion(s) could not be scored ({titles(evaluation.unscored)}). The score above covers only the rest. Press Score again to retry.
            </li>
          )}
          {unverified.length > 0 && (
            <li className="rounded-md border border-warn/60 bg-surface-2 px-3 py-2">
              Not verified: no quote was found in the answer for {titles(unverified)}. The total above still counts {unverified.length === 1 ? "that score" : "those scores"}, so check before trusting it.
            </li>
          )}
          {evaluation.low_confidence && (
            <li className="rounded-md border border-warn/60 bg-surface-2 px-3 py-2">Low confidence: the AI was unsure on several criteria. Run it again or review the ones marked unsure.</li>
          )}
        </ul>
      )}

      <ol className="m-0 flex list-none flex-col gap-3 p-0" aria-label="Results by criterion">
        {evaluation.results.map((r, i) => {
          const c = byId.get(r.criterion_id);
          if (!c) return null;
          const o = outcomeOf(c, r);
          const s = OUTCOME[o];
          const showEvidence = r.source !== "rule" && (r.score ?? 0) !== 0 && r.evidence.length > 0;
          const unchecked = isUnchecked(r);
          return (
            <li key={r.criterion_id} className={`flex flex-col gap-2 rounded-md border bg-surface p-3.5 ${activeId === r.criterion_id ? "border-accent" : "border-line"}`}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className={`inline-flex items-center gap-1.5 text-[0.8125rem] font-semibold ${s.text}`}>
                  {s.icon}
                  {s.word}
                </span>
                <span className="min-w-0 flex-1 font-medium">
                  {i + 1}. {c.title}
                </span>
                <span className="font-mono text-[0.875rem] tabular-nums">{scoreText(c, r)}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Tag>Weight {c.weight}</Tag>
                {c.critical && <Tag tone="fail">Critical</Tag>}
                {r.uncertain && <Tag tone="warn">Unsure</Tag>}
                {r.override && (r.override.score === r.score ? <Tag tone="pass">Reviewed</Tag> : <Tag>Changed by you</Tag>)}
                {unchecked && <Tag tone="warn">No checked evidence</Tag>}
                {r.source === "rule" && <Tag>Checked by code</Tag>}
              </div>
              <p className="m-0 text-[0.9375rem]">{r.error ?? r.reason}</p>
              {r.uncertain && r.runs.length > 1 && <p className="m-0 font-mono text-[0.75rem] text-muted">Runs: {r.runs.map((x) => (x === null ? "n/a" : x)).join(", ")}</p>}
              {showEvidence && (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {r.evidence.map((e) => (
                    <li key={e.quote} className={`rounded-sm border-l-[3px] py-0.5 pl-3 text-[0.875rem] ${e.verified ? "border-accent" : "border-warn text-muted"}`}>
                      “{e.quote}”
                      {!e.verified && <span className="ml-2 text-[0.75rem] font-semibold text-warn">Quote not found in the answer</span>}
                    </li>
                  ))}
                </ul>
              )}
              {r.override?.note && <p className="m-0 text-[0.875rem] text-muted">Your note: {r.override.note}</p>}
              {onReview && <ReviewControls key={`${r.criterion_id}-${r.override?.score ?? "x"}-${r.override?.note ?? ""}`} criterion={c} result={r} busy={reviewing} onReview={(o) => onReview(r.criterion_id, o)} />}
              {showEvidence && r.evidence.some((e) => e.verified) && (
                <div>
                  <Button size="sm" variant="ghost" onClick={() => onShow(r.criterion_id)}>
                    Show in answer
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {evaluation.meta && (
        <p className="m-0 font-mono text-[0.75rem] text-muted">
          {evaluation.meta.requested_runs && evaluation.meta.requested_runs > evaluation.meta.runs ? `Only ${evaluation.meta.runs} of ${evaluation.meta.requested_runs} runs finished because of the provider's limit · ` : ""}
          {evaluation.meta.judge} · {evaluation.meta.calls} calls · {(evaluation.meta.prompt_tokens + evaluation.meta.completion_tokens).toLocaleString()} tokens · {(evaluation.meta.elapsed_ms / 1000).toFixed(1)} s
        </p>
      )}
    </div>
  );
}
