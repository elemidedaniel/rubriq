import type { SampleCriterion } from "../sample";

export function RubricList({ criteria }: { criteria: SampleCriterion[] }) {
  return (
    <ol className="flex flex-col gap-2.5">
      {criteria.map((c, i) => (
        <li key={c.id} className="rounded-md border border-line bg-surface-2 px-3.5 py-3">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-surface font-mono text-[0.6875rem] text-muted ring-1 ring-line">
              {i + 1}
            </span>
            <div className="min-w-0">
              <div className="font-medium leading-snug">{c.title}</div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-muted">
                <span>{c.kind}</span>
                <span aria-hidden="true">·</span>
                <span>Weight {c.weight}</span>
                {c.critical ? (
                  <span className="rounded-full border border-line-strong px-2 py-px text-[0.6875rem] font-medium uppercase tracking-wide text-ink">
                    Critical
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}
