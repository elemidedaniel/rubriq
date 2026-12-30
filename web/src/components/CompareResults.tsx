import { explain } from "../api/client";
import type { CompareResponse, Criterion } from "../api/types";
import { formatScore, uncheckedIds } from "../state/outcome";
import { AlertIcon, CheckIcon } from "./icons";
import { Button } from "./ui";

export type CompareState = { status: "idle" } | { status: "running"; count: number } | { status: "done"; data: CompareResponse; criteria: Criterion[] } | { status: "error"; error: unknown };

/** Ranking first, then a criterion-by-answer table. The best score in a row is marked in words as well as colour. */
export function CompareResults({ state, onRetry, onSettings }: { state: CompareState; onRetry: () => void; onSettings: () => void }) {
  if (state.status === "idle") {
    return (
      <div className="flex flex-col gap-2 py-6">
        <p className="m-0 font-medium">Compare answers side by side</p>
        <p className="m-0 text-[0.9375rem] text-muted">Add two to four answers to the same question, then press Compare. You get a ranking and a table showing where each answer is stronger.</p>
      </div>
    );
  }
  if (state.status === "running") {
    return (
      <div className="flex flex-col gap-3 py-6" aria-busy="true">
        <p className="m-0 font-medium">Comparing {state.count} answers…</p>
        <div role="progressbar" aria-label="Comparing" className="h-2 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full w-1/3 animate-pulse rounded-full bg-accent" />
        </div>
        <p className="m-0 text-[0.8125rem] text-muted">Each answer is judged on every criterion. This can take a little while.</p>
      </div>
    );
  }
  if (state.status === "error") {
    const e = explain(state.error);
    return (
      <div role="alert" className="flex flex-col gap-3 rounded-md border border-fail/60 bg-surface-2 p-4">
        <p className="m-0 flex items-center gap-2 font-semibold">
          <AlertIcon /> {e.title}
        </p>
        <p className="m-0 text-[0.9375rem]">{e.hint}</p>
        <div className="flex gap-2">
          <Button variant="primary" size="sm" onClick={onRetry}>
            Try again
          </Button>
          {e.openSettings && (
            <Button size="sm" onClick={onSettings}>
              Open settings
            </Button>
          )}
        </div>
      </div>
    );
  }

  const { comparison: cmp, evaluations } = state.data;
  const labels = evaluations.map((e) => e.label);
  const kinds = new Map(state.criteria.map((c) => [c.id, c.kind]));
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 text-[1.0625rem] font-semibold" role="status">
        {cmp.winner ? `Best answer: ${cmp.winner}` : cmp.tie ? "It's a tie" : "No winner"}
      </p>
      {cmp.note && <p className="m-0 text-[0.875rem] text-muted">{cmp.note}</p>}

      <ol className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Ranking">
        {cmp.ranking.map((r) => {
          const ev = evaluations.find((e) => e.label === r.label)?.evaluation;
          return (
            <li key={r.label} className="flex items-center gap-3 rounded-md border border-line p-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-surface-2 font-mono text-[0.8125rem] font-semibold" aria-label={r.rank ? `Rank ${r.rank}` : "Not ranked"}>
                {r.rank ?? "–"}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{r.label}</span>
                <span className="block text-[0.8125rem] text-muted">
                  {r.verdict}
                  {ev?.incomplete ? " · partial, not ranked" : ""}
                  {ev?.low_confidence ? " · low confidence" : ""}
                  {ev && uncheckedIds(ev.results).length > 0 ? ` · ${uncheckedIds(ev.results).length} not verified` : ""}
                </span>
              </span>
              <span className="font-mono text-[1.125rem] font-semibold tabular-nums">{r.overall_display === null ? "–" : r.overall_display.toFixed(1)}</span>
            </li>
          );
        })}
      </ol>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[0.875rem]">
          <caption className="sr-only">Score for each criterion and answer. The best score in each row is marked Best.</caption>
          <thead>
            <tr>
              <th scope="col" className="border-b border-line-strong py-2 pr-3 text-left font-semibold">
                Criterion
              </th>
              {labels.map((l) => (
                <th key={l} scope="col" className="border-b border-line-strong px-2 py-2 text-left font-semibold">
                  {l}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cmp.criteria.map((row) => (
              <tr key={row.criterion_id}>
                <th scope="row" className="border-b border-line py-2 pr-3 text-left font-medium">
                  {row.title}
                </th>
                {labels.map((l) => {
                  const best = row.best.includes(l);
                  const s = row.scores[l] ?? null;
                  return (
                    <td key={l} className={`border-b border-line px-2 py-2 ${best ? "font-semibold text-pass" : ""}`}>
                      <span className="inline-flex items-center gap-1.5">
                        {formatScore(kinds.get(row.criterion_id) ?? "scale", s)}
                        {best && (
                          <>
                            <CheckIcon />
                            <span className="text-[0.75rem] uppercase tracking-wide">Best</span>
                          </>
                        )}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
