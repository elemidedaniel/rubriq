import type { Criterion, CriterionResult } from "../api/types";

export type Outcome = "pass" | "fail" | "na" | "error";

export function outcomeOf(c: Criterion, r: CriterionResult): Outcome {
  if (r.error && !r.override) return "error";
  const s = r.override ? r.override.score : r.score;
  if (s === null) return "na";
  return (c.kind === "scale" ? s >= 3 : s === 1) ? "pass" : "fail";
}

export function formatScore(kind: Criterion["kind"], s: number | null): string {
  if (s === null) return "Not applicable";
  if (kind === "scale") return `${s} / 5`;
  if (kind === "rule") return s === 1 ? "Pass" : "Fail";
  return s === 1 ? "Yes" : "No";
}

export function scoreText(c: Criterion, r: CriterionResult): string {
  if (r.error && !r.override) return "Not scored";
  return formatScore(c.kind, r.override ? r.override.score : r.score);
}

/** An AI score that says something is there, with no quote the code could find in the answer. */
export function isUnchecked(r: CriterionResult): boolean {
  return r.source === "ai" && !r.error && r.score !== null && r.score !== 0 && !r.evidence.some((e) => e.verified);
}

/** The unchecked scores that no person has reviewed yet, so the total still rests on them. */
export function uncheckedIds(results: CriterionResult[]): string[] {
  return results.filter((r) => !r.override && isUnchecked(r)).map((r) => r.criterion_id);
}
