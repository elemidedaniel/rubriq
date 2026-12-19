import type { Verdict } from "../sample";

const COLOUR: Record<Verdict, string> = {
  Excellent: "var(--rq-pass)",
  Good: "var(--rq-pass)",
  "Needs work": "var(--rq-warn)",
  Fail: "var(--rq-fail)",
};

export function ScoreRing({ value, verdict }: { value: number; verdict: Verdict }) {
  const r = 38;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative grid size-[104px] shrink-0 place-items-center" role="img" aria-label={`Overall score ${value.toFixed(1)} out of 100, ${verdict}`}>
      <svg viewBox="0 0 96 96" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="48" cy="48" r={r} fill="none" stroke="var(--rq-border)" strokeWidth="8" />
        <circle
          cx="48"
          cy="48"
          r={r}
          fill="none"
          stroke={COLOUR[verdict]}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={`${(c * value) / 100} ${c}`}
        />
      </svg>
      <div className="text-center leading-none">
        <div className="font-mono text-[1.625rem] font-semibold tabular-nums">{value.toFixed(1)}</div>
        <div className="mt-1 text-[0.6875rem] uppercase tracking-wider text-muted">of 100</div>
      </div>
    </div>
  );
}
