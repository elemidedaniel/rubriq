import { ANSWER, type SampleCriterion, type Status, type Verdict } from "../sample";
import { AlertIcon, CheckIcon, CrossIcon } from "./icons";
import { ScoreRing } from "./ScoreRing";

const STATUS: Record<Status, { label: string; tone: string; Icon: typeof CheckIcon }> = {
  pass: { label: "Pass", tone: "text-pass bg-[color-mix(in_srgb,var(--rq-pass)_12%,var(--rq-surface))]", Icon: CheckIcon },
  fail: { label: "Fail", tone: "text-fail bg-[color-mix(in_srgb,var(--rq-fail)_10%,var(--rq-surface))]", Icon: CrossIcon },
  uncertain: { label: "Uncertain", tone: "text-warn bg-[color-mix(in_srgb,var(--rq-warn)_12%,var(--rq-surface))]", Icon: AlertIcon },
};

function Quote({ text }: { text: string }) {
  const found = ANSWER.includes(text);
  return (
    <figure className="mt-2.5">
      <blockquote className="border-l-2 border-line-strong pl-3 font-mono text-[0.8125rem] leading-relaxed">“{text}”</blockquote>
      <figcaption className={"mt-1 flex items-center gap-1.5 pl-3 text-[0.75rem] " + (found ? "text-pass" : "text-warn")}>
        {found ? <CheckIcon /> : <AlertIcon />}
        {found ? "Quote found in the answer" : "Quote not found in the answer, so it is not counted as evidence"}
      </figcaption>
    </figure>
  );
}

function CriterionCard({ c }: { c: SampleCriterion }) {
  const s = STATUS[c.status];
  return (
    <li className="rounded-md border border-line px-3.5 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 font-medium leading-snug">{c.title}</div>
        <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[0.75rem] font-semibold ${s.tone}`}>
          <s.Icon />
          {s.label}
        </span>
      </div>
      <div className="mt-0.5 font-mono text-[0.8125rem] text-muted">{c.outcome}</div>
      <p className="mt-1.5 text-[0.9375rem] leading-relaxed">{c.reason}</p>
      {c.quote ? <Quote text={c.quote} /> : null}
    </li>
  );
}

export function Results({ overall, verdict, criteria }: { overall: number; verdict: Verdict; criteria: SampleCriterion[] }) {
  return (
    <>
      <div className="flex items-center gap-4 rounded-md bg-surface-2 p-4">
        <ScoreRing value={overall} verdict={verdict} />
        <div className="min-w-0">
          <div className="text-[1.375rem] font-semibold leading-tight tracking-tight">{verdict}</div>
          <p className="mt-1 text-[0.8125rem] text-muted">{criteria.length} criteria, each scored 3 times. One needs a second look.</p>
        </div>
      </div>
      <ul className="flex flex-col gap-2.5">
        {criteria.map((c) => (
          <CriterionCard key={c.id} c={c} />
        ))}
      </ul>
    </>
  );
}
