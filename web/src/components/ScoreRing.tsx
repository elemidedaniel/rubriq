import type { Verdict } from "../api/types";

const COLOUR: Record<Verdict, string> = {
  Excellent: "var(--rq-pass)",
  Good: "var(--rq-pass)",
  "Needs work": "var(--rq-warn)",
  Fail: "var(--rq-fail)",
  Incomplete: "var(--rq-warn)",
  "Not scored": "var(--rq-border-strong)",
};

export function ScoreRing({ value, verdict, partial = false }: { value: number | null; verdict: Verdict; partial?: boolean }) {
  const r = 38;
  const c = 2 * Math.PI * r;
  const shown = value === null ? "–" : value.toFixed(1);
  const label = value === null ? `No overall score, ${verdict}` : `Overall score ${shown} out of 100${partial ? ", partial" : ""}, ${verdict}`;
  return (
    <div className="relative grid size-[112px] shrink-0 place-items-center" role="img" aria-label={label}>
      <svg viewBox="0 0 96 96" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="48" cy="48" r={r} fill="none" stroke="var(--rq-border)" strokeWidth="8" />
        {value !== null && (
          <circle
            cx="48"
            cy="48"
            r={r}
            fill="none"
            stroke={COLOUR[verdict]}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${(c * value) / 100} ${c}`}
            style={{ transition: "stroke-dasharray 600ms var(--rq-ease)" }}
          />
        )}
      </svg>
      <div className="text-center leading-none">
        <div className="text-[1.875rem] font-semibold tabular-nums tracking-tight">{shown}</div>
        <div className="mt-1 text-[0.6875rem] uppercase tracking-wider text-muted">{partial ? "partial" : "of 100"}</div>
      </div>
    </div>
  );
}
