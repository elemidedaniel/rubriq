/* Turn evidence spans into non-overlapping segments of the answer, each knowing which criteria point at it. */

import type { CriterionResult } from "./types";

export interface Span {
  start: number;
  end: number;
  id: string;
}

/** Verified quotes as positions in a JavaScript string. The server counts characters, but
    JavaScript counts UTF-16 units, so an emoji earlier in the answer would shift every highlight. */
export function evidenceSpans(answer: string, results: Pick<CriterionResult, "criterion_id" | "evidence">[]): Span[] {
  const at = [0];
  for (const ch of answer) at.push((at[at.length - 1] as number) + ch.length);
  return results.flatMap((r) =>
    r.evidence.flatMap((e) => {
      const start = e.verified && e.start !== null ? at[e.start] : undefined;
      const end = e.verified && e.end !== null ? at[e.end] : undefined;
      return start === undefined || end === undefined ? [] : [{ start, end, id: r.criterion_id }];
    }),
  );
}

export interface Segment {
  text: string;
  ids: string[];
}

export function buildSegments(answer: string, spans: Span[]): Segment[] {
  const valid = spans.filter((s) => s.start >= 0 && s.end > s.start && s.end <= answer.length);
  const cuts = new Set<number>([0, answer.length]);
  for (const s of valid) {
    cuts.add(s.start);
    cuts.add(s.end);
  }
  const points = [...cuts].sort((a, b) => a - b);
  const out: Segment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i] as number;
    const b = points[i + 1] as number;
    if (a === b) continue;
    const ids = [...new Set(valid.filter((s) => s.start <= a && s.end >= b).map((s) => s.id))];
    const last = out[out.length - 1];
    if (last && last.ids.length === ids.length && last.ids.every((x, k) => x === ids[k])) last.text += answer.slice(a, b);
    else out.push({ text: answer.slice(a, b), ids });
  }
  return out;
}
