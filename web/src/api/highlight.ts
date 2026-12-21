/* Turn evidence spans into non-overlapping segments of the answer, each knowing which criteria point at it. */

export interface Span {
  start: number;
  end: number;
  id: string;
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
