/* Mirrors the API (docs/api.md). Keep in step with core/rubriq/models.py. */

export type Kind = "binary" | "scale" | "rule";
export type Verdict = "Excellent" | "Good" | "Needs work" | "Fail" | "Not scored" | "Incomplete";

export type RuleSpec =
  | { type: "word_count"; min_words: number; max_words: number | null }
  | { type: "includes"; terms: string[]; mode: "all" | "any" }
  | { type: "excludes"; terms: string[] }
  | { type: "pattern"; pattern: string; must_match: boolean }
  | { type: "json" };

export interface Criterion {
  id: string;
  title: string;
  description: string;
  kind: Kind;
  weight: number;
  critical: boolean;
  anchors: Record<string, string> | null;
  rule: RuleSpec | null;
}

export interface Thresholds {
  excellent: number;
  good: number;
  needs_work: number;
}

export interface Rubric {
  name: string;
  description: string;
  criteria: Criterion[];
  /** Only set by an imported rubric file; the server's defaults apply otherwise. */
  thresholds?: Thresholds;
}

export interface Submission {
  question: string;
  answer: string;
  reference: string;
}

export interface Evidence {
  quote: string;
  start: number | null;
  end: number | null;
  verified: boolean;
  note: string;
}

export interface CriterionResult {
  criterion_id: string;
  score: number | null;
  reason: string;
  evidence: Evidence[];
  source: "rule" | "ai" | "human";
  runs: (number | null)[];
  uncertain: boolean;
  failed_runs: number;
  error: string | null;
  override: { score: number | null; note: string } | null;
}

export interface Meta {
  judge: string;
  model: string;
  runs: number;
  requested_runs?: number;
  calls: number;
  failed_calls: number;
  prompt_tokens: number;
  completion_tokens: number;
  elapsed_ms: number;
}

export interface Agreement {
  reviewed: number;
  agreed: number;
  share: number | null;
}

export interface Evaluation {
  rubric_name: string;
  overall: number | null;
  overall_display: number | null;
  verdict: Verdict;
  capped: boolean;
  cap_causes: string[];
  low_confidence: boolean;
  uncertain_weight_share: number;
  incomplete: boolean;
  unscored: string[];
  meta: Meta | null;
  agreement: Agreement;
  results: CriterionResult[];
}

export type ProviderId = "groq" | "openai-compatible" | "mock";

export interface JudgeSpec {
  provider: ProviderId;
  model?: string | null;
  base_url?: string | null;
}

export interface ScoreRequest {
  rubric: Rubric;
  submission: Submission;
  runs: number;
  judge: JudgeSpec;
}

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  needs_key: boolean;
  default_model: string | null;
  available: boolean;
  note: string;
}

export interface ProvidersResponse {
  providers: ProviderInfo[];
  limits: {
    max_runs: number;
    max_criteria: number;
    max_answer_chars: number;
    compare_answers: [number, number];
    max_body_kb: number;
    max_calls: number;
  };
}

export interface RescoreRequest {
  rubric: Rubric;
  results: CriterionResult[];
  meta?: Meta | null;
}

export interface CompareRequest {
  rubric: Rubric;
  question: string;
  reference: string;
  answers: { label: string; answer: string }[];
  runs: number;
  judge: JudgeSpec;
}

export interface RankEntry {
  label: string;
  rank: number | null;
  overall_display: number | null;
  verdict: Verdict;
}

export interface CompareRow {
  criterion_id: string;
  title: string;
  scores: Record<string, number | null>;
  best: string[];
}

export interface Comparison {
  ranking: RankEntry[];
  winner: string | null;
  tie: boolean;
  margin: number | null;
  note: string;
  criteria: CompareRow[];
}

export interface CompareResponse {
  comparison: Comparison;
  evaluations: { label: string; evaluation: Evaluation }[];
}
