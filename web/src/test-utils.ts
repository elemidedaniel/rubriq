import type { Criterion, CriterionResult, Evaluation, ProvidersResponse } from "./api/types";

export const PROVIDERS: ProvidersResponse = {
  providers: [
    { id: "groq", label: "Groq", needs_key: true, default_model: "openai/gpt-oss-120b", available: true, note: "" },
    { id: "openai-compatible", label: "OpenAI-compatible server", needs_key: true, default_model: null, available: false, note: "Turned off on this server." },
    { id: "mock", label: "Demo judge", needs_key: false, default_model: null, available: true, note: "" },
  ],
  limits: { max_runs: 5, max_criteria: 30, max_answer_chars: 50000, compare_answers: [2, 4], max_body_kb: 512, max_calls: 300 },
};

export const crit = (id: string, over: Partial<Criterion> = {}): Criterion => ({
  id,
  title: id.toUpperCase(),
  description: "",
  kind: "scale",
  weight: 1,
  critical: false,
  anchors: null,
  rule: null,
  ...over,
});

export const result = (id: string, over: Partial<CriterionResult> = {}): CriterionResult => ({
  criterion_id: id,
  score: 4,
  reason: "Because.",
  evidence: [],
  source: "ai",
  runs: [4],
  uncertain: false,
  failed_runs: 0,
  error: null,
  override: null,
  ...over,
});

export const evaluation = (results: CriterionResult[], over: Partial<Evaluation> = {}): Evaluation => ({
  rubric_name: "Test rubric",
  overall: 75,
  overall_display: 75,
  verdict: "Good",
  capped: false,
  cap_causes: [],
  low_confidence: false,
  uncertain_weight_share: 0,
  incomplete: false,
  unscored: [],
  meta: { judge: "groq / m", model: "m", runs: 1, calls: 1, failed_calls: 0, prompt_tokens: 100, completion_tokens: 20, elapsed_ms: 1500 },
  agreement: { reviewed: 0, agreed: 0, share: null },
  results,
  ...over,
});

export const sse = (events: [string, unknown][]): string => events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join("");

/** A fetch Response that streams the given text in small chunks, like a real server would. */
export function streamResponse(text: string, chunk = 40): Response {
  const bytes = new TextEncoder().encode(text);
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (i >= bytes.length) return c.close();
      c.enqueue(bytes.slice(i, i + chunk));
      i += chunk;
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

export const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
