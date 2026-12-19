/* Sample data for the Phase 0 design preview. The real scoring engine lives in core/ (Python). */

export type Verdict = "Excellent" | "Good" | "Needs work" | "Fail";
export type Status = "pass" | "fail" | "uncertain";
export type Kind = "Yes/No" | "1 to 5" | "Rule";

export interface SampleCriterion {
  id: string;
  title: string;
  kind: Kind;
  weight: number;
  critical?: boolean;
  status: Status;
  normalised: number;
  outcome: string;
  reason: string;
  quote?: string;
}

export const QUESTION = "Explain why the sky is blue to a 10-year-old.";

export const ANSWER =
  "The sky looks blue because sunlight is made of many colours. When it enters the air, the small molecules scatter blue light much more than red light. That scattered blue light reaches your eyes from every direction, so the whole sky looks blue. At sunset the light travels through more air, so the blue is scattered away and we see orange and red.";

export const countWords = (text: string): number => text.trim().split(/\s+/).filter(Boolean).length;

export const CRITERIA: SampleCriterion[] = [
  {
    id: "accurate",
    title: "Scientifically accurate",
    kind: "1 to 5",
    weight: 3,
    critical: true,
    status: "pass",
    normalised: 1,
    outcome: "5 of 5",
    reason: "Names scattering as the cause and explains the sunset colours correctly.",
    quote: "scatter blue light much more than red light",
  },
  {
    id: "age",
    title: "Suitable for a 10-year-old",
    kind: "1 to 5",
    weight: 2,
    status: "pass",
    normalised: 0.75,
    outcome: "4 of 5",
    reason: "Plain words throughout. “Molecules” is the only harder term.",
    quote: "small molecules",
  },
  {
    id: "length",
    title: "Under 120 words",
    kind: "Rule",
    weight: 1,
    status: "pass",
    normalised: 1,
    outcome: "Pass",
    reason: `Checked by code: ${countWords(ANSWER)} words, limit 120.`,
  },
  {
    id: "analogy",
    title: "Uses an everyday comparison",
    kind: "Yes/No",
    weight: 1,
    status: "fail",
    normalised: 0,
    outcome: "No",
    reason: "It explains the science directly and never compares it to something familiar.",
  },
  {
    id: "tone",
    title: "Warm, encouraging tone",
    kind: "1 to 5",
    weight: 1,
    status: "uncertain",
    normalised: 0.5,
    outcome: "3 of 5",
    reason: "The three runs gave 2, 3 and 5, so treat this score with care.",
    quote: "what a wonderful question",
  },
];

export function previewScore(criteria: SampleCriterion[]): { overall: number; verdict: Verdict } {
  const total = criteria.reduce((n, c) => n + c.weight, 0);
  const sum = criteria.reduce((n, c) => n + c.weight * c.normalised, 0);
  const overall = (100 * sum) / total;
  const verdict: Verdict =
    overall >= 85 ? "Excellent" : overall >= 70 ? "Good" : overall >= 50 ? "Needs work" : "Fail";
  return { overall, verdict };
}

/** Split the answer into plain and highlighted runs for the verified quotes. */
export function highlightAnswer(answer: string, quotes: string[]): { text: string; mark: boolean }[] {
  const spans = quotes
    .map((q) => ({ start: answer.indexOf(q), len: q.length }))
    .filter((s) => s.start >= 0)
    .sort((a, b) => a.start - b.start);
  const out: { text: string; mark: boolean }[] = [];
  let at = 0;
  for (const s of spans) {
    if (s.start < at) continue;
    if (s.start > at) out.push({ text: answer.slice(at, s.start), mark: false });
    out.push({ text: answer.slice(s.start, s.start + s.len), mark: true });
    at = s.start + s.len;
  }
  if (at < answer.length) out.push({ text: answer.slice(at), mark: false });
  return out;
}
